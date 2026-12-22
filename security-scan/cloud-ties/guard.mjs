#!/usr/bin/env node
// Cloud ties: the scan's check that a change adds no new tie to one cloud outside that cloud's own
// place. It names no cloud, part, place or word: every one is read from words.json and the calling
// repository's policy, so a new cloud is a change of data alone. The one entry the cloud-ties job and the readings driver
// (read.mjs) both run.
//
// Semgrep's open-source engine, the image the shared scan's Semgrep job pins, matches the words of
// words.json beside this file and nothing else: one rule per matcher, no paths, no pattern-not.
// Every path and line rule is applied here afterwards, by the predicates dazzer's readiness scanner
// applies (scripts/lib/move-readiness-scan.mjs): never-read files, whole-line comments, onlyIn,
// keptWithSignin, each cloud's place, and the calling repository's own guards and homes in its
// .github/cloud-ties.json, read at the base commit so a change never lets itself in.
//
// Three steps, the guard running the first and the last. The engine's container is started by the
// workflow step between them, never here: a runner's container engine may run in a container of its
// own that shares only GITHUB_WORKSPACE with the job, so every folder it is handed lies there.
//
//   guard.mjs prepare --target <checkout> --base <commit> --head <commit> --out <folder>
//       reads the change through git, checks the head out as the commit holds it (whatever the
//       change's .gitattributes says), removes the change's quieting files, writes an empty
//       .semgrepignore and commits that on top, as the Semgrep job does. It refuses a checkout
//       holding changes nothing has committed, so a local run never loses work. Into --out, which
//       must lie inside GITHUB_WORKSPACE when that is set, it writes the rules, the files to read
//       and the commit the engine compares with, and records the change, or why it could not read it.
//   the engine's run: engineRun below, written out in the workflow step; its answer and exit code
//       land in --out.
//   guard.mjs judge --target <checkout> --out <folder>
//       judges the engine's answer and says each item. An answer missing, empty or unreadable, or an
//       exit code other than 0 or 1, is an item: the scan did not run.
//
// Reporting only until CLOUD_TIES_MODE and SECURITY_SCAN_MODE both read blocking: then judge exits
// 1 on any item.

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readMode } from '../decide.mjs';

// The Semgrep job's own image text (security-scan.yml), held equal by the test.
export const SEMGREP_IMAGE = 'semgrep/semgrep:1.182.0@sha256:4a34048c04fef049f71665047f074cffb00cc3d89482f965a5cd151d589237af';
export const WORDS_PATH = fileURLToPath(new URL('./words.json', import.meta.url));
export const POLICY_FILE = '.github/cloud-ties.json';
export const COPY_FILE = '.github/cloud-words.json';
// Where the engine's container sees the checkout and --out.
export const MOUNT = '/src';
export const OUT_MOUNT = '/out';
// What prepare and the engine leave in --out, and judge reads.
export const OUT = Object.freeze({ rules: 'rules.yml', includes: 'includes', baseline: 'baseline', change: 'change.json', answer: 'semgrep.out', exit: 'semgrep.exit' });
const QUIETING = new Set(['.semgrepignore', '.gitleaksignore', '.gitleaks.toml', 'osv-scanner.toml']);
// git reads a file as binary when its first 8000 bytes hold a NUL.
const BINARY_BYTES = 8000;
// No conversion between the bytes a commit holds and the bytes a checkout writes.
const AS_COMMITTED = '* -text -ident -filter !eol !working-tree-encoding\n';
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const RULE_ID = /(?:^|\.)ct-(\d+)$/;
const GENERIC_SHAPES = ['suffix', 'segment', 'inName', 'nameLike', 'name'];
const SHAPES = [...GENERIC_SHAPES, 'path', 'under', 'prefix'];

// ---------- the switch ----------

// readMode reads an empty value as blocking and names SECURITY_SCAN_MODE in its notes, so an unset
// CLOUD_TIES_MODE never reaches it: the guard lands reporting only until it is set.
export function cloudTiesMode(cloudRaw, securityRaw) {
  const notes = [];
  let cloud;
  if (cloudRaw === undefined || cloudRaw === null || cloudRaw === '') {
    cloud = 'report-only';
    notes.push('CLOUD_TIES_MODE is unset; read as report-only');
  } else {
    const read = readMode(cloudRaw);
    cloud = read.mode;
    if (read.note) notes.push(read.note.replaceAll('SECURITY_SCAN_MODE', 'CLOUD_TIES_MODE'));
  }
  const security = readMode(securityRaw);
  if (security.note) notes.push(security.note);
  return { blocking: cloud === 'blocking' && security.mode === 'blocking', notes };
}

// ---------- the words and the policy ----------

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.length > 0;

function checkKeys(object, allowed, where) {
  if (!isObject(object)) throw new Error(`${where} is not an object`);
  const extra = Object.keys(object).filter((key) => !allowed.includes(key));
  if (extra.length) throw new Error(`${where} holds ${extra.map((key) => `"${key}"`).join(', ')}, which it may not`);
}

function checkNeverRead(entry, where, shapes) {
  checkKeys(entry, [...SHAPES, 'suffixes', 'exceptNames', 'exceptReason', 'reason'], where);
  const held = SHAPES.filter((shape) => entry[shape] !== undefined);
  if (held.length !== 1 || !shapes.includes(held[0])) {
    throw new Error(`${where} must hold exactly one of ${shapes.join(', ')}; it holds ${held.join(', ') || 'none'}`);
  }
  if (!isText(entry[held[0]])) throw new Error(`${where}'s ${held[0]} is not text`);
  if (held[0] === 'under') {
    if (!Array.isArray(entry.suffixes) || !entry.suffixes.length || !entry.suffixes.every(isText)) throw new Error(`${where} has no suffixes`);
    if (entry.exceptNames !== undefined && !(Array.isArray(entry.exceptNames) && entry.exceptNames.every(isText))) throw new Error(`${where}'s exceptNames is not a list of names`);
  } else if (entry.suffixes !== undefined || entry.exceptNames !== undefined) {
    throw new Error(`${where} holds suffixes or exceptNames without under`);
  }
  if (held[0] === 'nameLike') new RegExp(entry.nameLike);
}

// words.json holds what is true in every repository: only the generic never-read shapes, and no
// path, guard or home, which belong to one repository's policy.
export function checkWords(words) {
  checkKeys(words, ['about', 'clouds', 'groups', 'selections', 'keptOnEveryCloud', 'places', 'neverRead', 'commentMarks'], 'words.json');
  if (!isObject(words.clouds)) throw new Error('words.json has no clouds');
  for (const [cloud, entry] of Object.entries(words.clouds)) {
    checkKeys(entry, ['folders'], `words.json's cloud ${cloud}`);
    if (!Array.isArray(entry.folders) || !entry.folders.every(isText)) throw new Error(`words.json's cloud ${cloud} has no folders`);
  }
  if (!isObject(words.groups)) throw new Error('words.json has no groups');
  for (const [name, group] of Object.entries(words.groups)) {
    checkKeys(group, ['cloud', 'why', 'parts'], `words.json's group ${name}`);
    if (!Object.hasOwn(words.clouds, group.cloud)) throw new Error(`words.json's group ${name} names no cloud of its list`);
    if (!Array.isArray(group.parts) || !group.parts.length) throw new Error(`words.json's group ${name} has no parts`);
    for (const part of group.parts) {
      checkKeys(part, ['part', 'matchers'], `words.json's group ${name}'s part`);
      if (!isText(part.part) || !Array.isArray(part.matchers) || !part.matchers.length) throw new Error(`words.json's group ${name} has a part with no name or matchers`);
      for (const matcher of part.matchers) {
        checkKeys(matcher, ['token', 'caseSensitive', 'pattern', 'flags', 'regionalHost', 'program', 'onlyIn', 'keptWithSignin', 'what'], `a matcher of ${name} ${part.part}`);
        patternOf(matcher);
        if (matcher.onlyIn !== undefined) {
          checkKeys(matcher.onlyIn, ['files', 'reason'], `the onlyIn of a matcher of ${name} ${part.part}`);
          new RegExp(matcher.onlyIn.files);
        }
      }
    }
  }
  if (!isObject(words.selections) || !Array.isArray(words.selections.readiness)) throw new Error('words.json has no readiness selection');
  for (const name of words.selections.readiness) if (!Object.hasOwn(words.groups, name)) throw new Error(`the readiness selection names ${name}, no group of words.json`);
  if (!Object.hasOwn(words.groups, words.keptOnEveryCloud)) throw new Error('words.json\'s keptOnEveryCloud names no group of its list');
  checkKeys(words.places, ['about', 'clouds', 'shared', 'adapters', 'workflows'], "words.json's places");
  if (!isText(words.places.clouds) || !isText(words.places.adapters) || !isText(words.places.workflows) || !Array.isArray(words.places.shared)) {
    throw new Error("words.json's places are not as the guard reads them");
  }
  if (!Array.isArray(words.neverRead)) throw new Error('words.json has no neverRead list');
  words.neverRead.forEach((entry, index) => checkNeverRead(entry, `words.json's neverRead ${index + 1}`, GENERIC_SHAPES));
  checkKeys(words.commentMarks, ['kinds', 'otherwise'], "words.json's commentMarks");
  if (!Array.isArray(words.commentMarks.kinds) || !Array.isArray(words.commentMarks.otherwise)) throw new Error("words.json's commentMarks are not as the guard reads them");
  for (const kind of words.commentMarks.kinds) {
    checkKeys(kind, ['files', 'marks'], "a kind of words.json's commentMarks");
    new RegExp(kind.files);
  }
  return words;
}

export function readWords(text = readFileSync(WORDS_PATH, 'utf8')) {
  return checkWords(JSON.parse(text));
}

const EMPTY_POLICY = Object.freeze({ neverRead: [], places: [], guards: [], homes: [] });

// A repository's own policy: what is true only there. Read at the base commit.
export function readPolicy(text, words) {
  if (text === null || text === undefined) return EMPTY_POLICY;
  let policy;
  try {
    policy = JSON.parse(text);
  } catch (error) {
    throw new Error(`${POLICY_FILE} is not JSON: ${error.message}`);
  }
  checkKeys(policy, ['about', 'neverRead', 'places', 'guards', 'homes'], POLICY_FILE);
  const list = (key) => {
    const value = policy[key] ?? [];
    if (!Array.isArray(value)) throw new Error(`${POLICY_FILE}'s ${key} is not a list`);
    return value;
  };
  const neverRead = list('neverRead');
  neverRead.forEach((entry, index) => checkNeverRead(entry, `${POLICY_FILE}'s neverRead ${index + 1}`, SHAPES));
  const places = list('places');
  for (const place of places) {
    checkKeys(place, ['folder', 'cloud', 'reason'], `a place of ${POLICY_FILE}`);
    if (!isText(place.folder) || !place.folder.endsWith('/')) throw new Error(`a place of ${POLICY_FILE} names no folder ending in /`);
    if (!Object.hasOwn(words.clouds, place.cloud)) throw new Error(`a place of ${POLICY_FILE} names no cloud of words.json`);
  }
  const guards = list('guards');
  for (const guard of guards) {
    checkKeys(guard, ['path', 'line', 'reason'], `a guard of ${POLICY_FILE}`);
    if (!isText(guard.path) || !isText(guard.line)) throw new Error(`a guard of ${POLICY_FILE} names no path or line`);
  }
  const homes = list('homes');
  for (const home of homes) {
    checkKeys(home, ['path', 'cloud', 'part', 'lineStarts', 'reason'], `a home of ${POLICY_FILE}`);
    if (!isText(home.path) || !isText(home.part)) throw new Error(`a home of ${POLICY_FILE} names no path or part`);
    if (!Object.hasOwn(words.clouds, home.cloud)) throw new Error(`a home of ${POLICY_FILE} names no cloud of words.json`);
    if (home.lineStarts !== undefined && !(Array.isArray(home.lineStarts) && home.lineStarts.length && home.lineStarts.every(isText))) {
      throw new Error(`a home of ${POLICY_FILE} has lineStarts that are not a list of text`);
    }
  }
  return { neverRead, places, guards, homes };
}

// ---------- the rules ----------

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A process call and the quoted program it runs, as PR 13's count.mjs reads one: the first argument
// of spawn, execFile, execa and their kin, or the first of a list handed to Python's subprocess calls.
const GAP = String.raw`(?:\s|/\*(?:[^*]|\*(?!/))*\*/|//[^\n]*(?![^\n])|#[^\n]*(?![^\n]))*`;
const PROCESS_CALL = String.raw`\b(?:(?:spawn|spawnSync|execFile|execFileSync|execa|execaSync|execvp|execlp|create_subprocess_exec)${GAP}\(${GAP}(?:\[${GAP})?|(?:run|call|check_call|check_output|Popen)${GAP}\(${GAP}[[(]${GAP})`;

// The one pattern-regex of a matcher.
export function patternOf(matcher) {
  const shapes = ['token', 'pattern', 'regionalHost', 'program'].filter((key) => matcher[key] !== undefined);
  if (shapes.length !== 1) throw new Error(`a matcher must be exactly one of token, pattern, regionalHost or program; this one is ${shapes.join(', ') || 'none'}`);
  if (matcher.token !== undefined) {
    if (!isText(matcher.token)) throw new Error('a token is not text');
    return `${matcher.caseSensitive ? '' : '(?i)'}${escapeRegex(matcher.token)}`;
  }
  if (matcher.pattern !== undefined) {
    const flags = matcher.flags ?? '';
    if (flags !== '' && flags !== 'i') throw new Error(`a pattern's flags must be none or i, not "${flags}"`);
    new RegExp(matcher.pattern, flags);
    return `${flags === 'i' ? '(?i)' : ''}${matcher.pattern}`;
  }
  if (matcher.regionalHost !== undefined) {
    const { service, domain } = matcher.regionalHost;
    if (!isText(service) || !isText(domain)) throw new Error('a regionalHost names no service or domain');
    return `(?i)${escapeRegex(service)}(?:\\.(?:[a-z0-9-]|\\$\\{[^}\\n]*\\})+)*\\.${escapeRegex(domain)}`;
  }
  if (!isText(matcher.program)) throw new Error('a program is not text');
  return `${PROCESS_CALL}["'\`](?:[^"'\`\\s]*[\\\\/])?${escapeRegex(matcher.program)}(?:\\.(?:[eE][xX][eE]|[cC][mM][dD]|[bB][aA][tT]))?["'\`]`;
}

// A pattern-regex as a JavaScript RegExp: Semgrep's leading (?i) becomes the i flag.
export function jsRegExpOf(regex, flags = '') {
  return regex.startsWith('(?i)') ? new RegExp(regex.slice(4), `i${flags}`) : new RegExp(regex, flags);
}

// One rule per matcher of the named groups, in words.json's order; a rule's id is ct-<index>.
export function rulesOf(words, groups = Object.keys(words.groups)) {
  const table = [];
  for (const group of groups) {
    const { cloud, parts } = words.groups[group];
    for (const { part, matchers } of parts) {
      for (const matcher of matchers) {
        table.push({ id: `ct-${table.length}`, group, cloud, part, matcher, regex: patternOf(matcher), onlyIn: matcher.onlyIn ? new RegExp(matcher.onlyIn.files) : null });
      }
    }
  }
  return table;
}

export function semgrepConfig(table) {
  return {
    rules: table.map((rule) => ({
      id: rule.id,
      languages: ['regex'],
      severity: 'ERROR',
      message: `${rule.group} ${rule.part}: a word tying the code to ${rule.cloud}`,
      'pattern-regex': rule.regex,
    })),
  };
}

// ---------- the predicates ----------

export function isNeverRead(path, entries) {
  const segments = path.split('/');
  const name = segments[segments.length - 1] ?? '';
  const folders = segments.slice(0, -1);
  return entries.some((rule) =>
    (rule.suffix !== undefined && path.toLowerCase().endsWith(rule.suffix)) ||
    (rule.segment !== undefined && folders.includes(rule.segment)) ||
    (rule.inName !== undefined && name.includes(rule.inName)) ||
    (rule.name !== undefined && name === rule.name) ||
    (rule.nameLike !== undefined && new RegExp(rule.nameLike).test(name)) ||
    (rule.path !== undefined && path === rule.path) ||
    (rule.prefix !== undefined && path.startsWith(rule.prefix)) ||
    (rule.under !== undefined && path.startsWith(rule.under) &&
      (rule.suffixes ?? []).some((suffix) => path.endsWith(suffix)) && !(rule.exceptNames ?? []).includes(name)));
}

export function commentMarksFor(path, commentMarks) {
  return commentMarks.kinds.find(({ files }) => new RegExp(files).test(path))?.marks ?? commentMarks.otherwise;
}

// A /* opening the line makes it a comment only when no code follows the comment's close.
export function isCommentLine(trimmed, marks) {
  return marks.some((mark) => (mark === '/*'
    ? trimmed.startsWith('/*') && (!trimmed.includes('*/') || /\*\/\s*$/.test(trimmed))
    : trimmed.startsWith(mark)));
}

// The clouds whose place this path is in; '*' for a place that is every cloud's.
export function placesOf(path, words, policy) {
  const found = new Set();
  const folders = path.split('/').slice(0, -1);
  const name = path.split('/').pop();
  const cloudOfFolder = (folder) => Object.entries(words.clouds).find(([, entry]) => entry.folders.includes(folder.toLowerCase()))?.[0];
  for (let at = 0; at < folders.length - 1; at++) {
    const next = folders[at + 1];
    if (folders[at] === words.places.clouds && words.places.shared.includes(next)) found.add('*');
    else if (folders[at] === words.places.clouds || folders[at] === words.places.adapters) {
      const cloud = cloudOfFolder(next);
      if (cloud) found.add(cloud);
    }
  }
  const { workflows } = words.places;
  if (path.startsWith(workflows) && !path.slice(workflows.length).includes('/')) {
    for (const word of name.split(/[^A-Za-z0-9]+/)) {
      const cloud = cloudOfFolder(word);
      if (cloud) found.add(cloud);
    }
  }
  for (const place of policy.places) if (path.startsWith(place.folder)) found.add(place.cloud);
  return found;
}

// The judge's own reading of words: each rule compiled for one line, as dazzer's partOf reads one.
export function judgeOf(words, policy) {
  const table = rulesOf(words);
  const kept = words.keptOnEveryCloud;
  const signin = table.filter((rule) => rule.group === kept).map((rule) => jsRegExpOf(rule.regex));
  const signinPart = words.groups[kept].parts[0].part;
  const signinCloud = words.groups[kept].cloud;
  const neverRead = [...words.neverRead, ...policy.neverRead];
  // Is a hit of this rule, on this line of this file, an item? `single`: the hit stays on one line.
  const isItem = (rule, path, text, single) => {
    if (isNeverRead(path, neverRead)) return false;
    if (rule.onlyIn && !rule.onlyIn.test(path)) return false;
    if (single && isCommentLine(text.trimStart(), commentMarksFor(path, words.commentMarks))) return false;
    let { group, cloud, part } = rule;
    if (rule.matcher.keptWithSignin && signin.some((regex) => regex.test(text))) {
      group = kept;
      cloud = signinCloud;
      part = signinPart;
    }
    const places = placesOf(path, words, policy);
    if (places.has('*') || places.has(cloud) || (group === kept && places.size > 0)) return false;
    if (!single) return true;
    const trimmed = text.trim();
    if (policy.guards.some((guard) => guard.path === path && guard.line === trimmed)) return false;
    return !policy.homes.some((home) => home.path === path && home.cloud === cloud && home.part === part &&
      (!home.lineStarts || home.lineStarts.some((start) => trimmed.startsWith(start))));
  };
  return { table, isItem };
}

// A line with its versions and pins left out: two or three numbers joined by dots, a v and its number,
// a commit id after an @, an image's checksum. Two lines alike in this are the same tie at two versions.
// A version stands on its own: a number inside a name (builds-v1), a path or an address (10.0.0.0/8) is
// part of what the line names, and so is a word after a version (1.31.4-gke.1), so a change there stands.
const VERSION = /\bsha256:[0-9a-f]{64}\b|(?<=@)[0-9a-f]{40}\b|(?<![\w./-])v?\d+\.\d+(?:\.\d+)?(?![\w./])|(?<![\w./-])v\d+(?![\w./-])/g;
const withoutVersion = (text) => text.trim().replace(VERSION, '#');

// Each new finding the predicates leave standing. `linesOf(path)` reads a file's lines at the head,
// `baseLinesOf(path)` at the merge base; `moves` maps a renamed file to its old path. A
// finding in a moved file stands unless the old file held a line of the same trimmed text that was
// an item there too: a tie moved from outside a place to outside a place. Each such old line excuses
// one new line, the first in the file, and is then used up. A finding in a file that stayed where it
// was is no new tie when only a version on its line changed: the file held that tie at the merge base,
// in lines the finding's own rule matches, and holds no more of them now.
export function judge({ findings, table, isItem, linesOf, baseLinesOf = () => null, moves = new Map(), binaries = new Set() }) {
  const items = [];
  // Per moved file and trimmed text, the new lines an old line has excused.
  const excused = new Map();
  const ordered = [...findings].sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
  for (const finding of ordered) {
    // The empty .semgrepignore lets the engine read .git/, and the engine reads a binary file too:
    // neither is the change's code.
    if (finding.path.startsWith('.git/') || binaries.has(finding.path)) continue;
    const rule = table[finding.rule];
    const text = linesOf(finding.path)?.[finding.line - 1] ?? '';
    const single = finding.endLine === finding.line;
    if (!isItem(rule, finding.path, text, single)) continue;
    const old = moves.get(finding.path);
    if (old === undefined && single) {
      const tie = withoutVersion(text);
      const names = jsRegExpOf(rule.regex);
      const held = (lines) => (lines ?? []).filter((line) => withoutVersion(line) === tie && names.test(line) && isItem(rule, finding.path, line, true)).length;
      const stood = held(baseLinesOf(finding.path));
      if (stood > 0 && held(linesOf(finding.path)) <= stood) continue;
    }
    if (old !== undefined && single) {
      const trimmed = text.trim();
      const id = `${finding.path}\0${trimmed}`;
      if (!excused.has(id)) excused.set(id, new Set());
      const lines = excused.get(id);
      const standing = (baseLinesOf(old) ?? []).filter((line) => line.trim() === trimmed && isItem(rule, old, line, true)).length;
      if (standing > 0 && (lines.has(finding.line) || lines.size < standing)) {
        lines.add(finding.line);
        continue;
      }
    }
    items.push({
      file: finding.path,
      line: finding.line,
      message: `${finding.path}:${finding.line} ${rule.group} ${rule.part}: a new tie to ${rule.cloud} outside its place${old !== undefined ? ` (moved from ${old})` : ''}`,
    });
  }
  return items;
}

// ---------- Semgrep's output ----------

// Every field read is checked for its type: a missing one means the scan did not run.
export function readSemgrepOutput(text, table) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Semgrep's output is not JSON: ${String(text).slice(0, 200)}`);
  }
  if (!isObject(json)) throw new Error("Semgrep's output is not an object");
  if (!Array.isArray(json.results)) throw new Error("Semgrep's output has no results list");
  if (!isObject(json.paths) || !Array.isArray(json.paths.scanned) || !json.paths.scanned.every((path) => typeof path === 'string')) {
    throw new Error("Semgrep's output has no paths.scanned list");
  }
  if (!Array.isArray(json.errors)) throw new Error("Semgrep's output has no errors list");
  const clean = (path) => path.replace(/^\.\//, '').replace(new RegExp(`^${MOUNT}/`), '');
  const findings = json.results.map((result, index) => {
    const where = `Semgrep's result ${index + 1}`;
    if (!isObject(result) || typeof result.check_id !== 'string' || typeof result.path !== 'string') throw new Error(`${where} has no check_id or path`);
    const id = RULE_ID.exec(result.check_id);
    if (!id || Number(id[1]) >= table.length) throw new Error(`${where} names a rule this run did not build: ${result.check_id.slice(0, 80)}`);
    if (!isObject(result.start) || !Number.isInteger(result.start.line) || result.start.line < 1) throw new Error(`${where} has no start.line`);
    if (!isObject(result.end) || !Number.isInteger(result.end.line) || result.end.line < result.start.line) throw new Error(`${where} has no end.line`);
    return { rule: Number(id[1]), path: clean(result.path), line: result.start.line, endLine: result.end.line };
  });
  const errors = json.errors.map((error, index) => {
    if (!isObject(error)) throw new Error(`Semgrep's error ${index + 1} is not an object`);
    const type = Array.isArray(error.type) ? error.type[0] : error.type;
    return {
      level: typeof error.level === 'string' ? error.level : 'error',
      type: typeof type === 'string' ? type : undefined,
      path: typeof error.path === 'string' && error.path ? clean(error.path) : undefined,
      message: String(error.message ?? type ?? 'no message').slice(0, 300),
    };
  });
  return { findings, scanned: new Set(json.paths.scanned.map(clean)), errors };
}

// Semgrep's errors as items and notices. A rule that ran out of time on a file (level warn, type
// Timeout) leaves that file partly read, so a new tie in it could pass as clean: it is an item, as is
// any error naming a file. Only a warning that names no file and is not a timeout is a notice.
export function engineErrors(errors) {
  const items = [];
  const notes = [];
  for (const error of errors) {
    if (error.level === 'warn' && error.type !== 'Timeout' && !error.path) notes.push(`the engine warned: ${error.message}`);
    else if (error.level === 'warn') items.push({ ...(error.path && { file: error.path }), message: `the engine did not finish reading ${error.path ?? 'a file'}: ${error.message}` });
    else items.push({ ...(error.path && { file: error.path }), message: `the engine reported an error: ${error.message}` });
  }
  return { items, notes };
}

// ---------- what the change changes ----------

// From `git diff-tree --raw -z` against the merge base: every file the head holds that the change
// touches, whatever status letter git gives it, with its content's id and whether it is a symlink or
// a submodule; and each renamed file's old path. A copy has no old path: its ties are new.
export function changesOf(raw) {
  const changed = [];
  const moves = new Map();
  const parts = raw.split('\0');
  for (let at = 0; at < parts.length;) {
    const meta = parts[at];
    if (!meta) { at++; continue; }
    const [, newMode, , oid, status] = meta.slice(1).split(' ');
    const paired = /^[RC]/.test(status);
    const path = paired ? parts[at + 2] : parts[at + 1];
    if (status.startsWith('R')) moves.set(path, parts[at + 1]);
    changed.push({ path, oid, kind: newMode === '120000' ? 'symlink' : newMode === '160000' ? 'submodule' : 'file' });
    at += paired ? 3 : 2;
  }
  return { changed, moves };
}

// The changed files that are binary by their content at the head, never by an attribute: git's own
// test, over the same bytes, read for every file in one git process.
function binariesOf(must, changed) {
  const files = changed.filter(({ kind }) => kind === 'file');
  const binaries = new Set();
  if (!files.length) return binaries;
  const batch = must(['cat-file', '--batch'], { input: Buffer.from(`${files.map(({ oid }) => oid).join('\n')}\n`), buffer: true });
  let at = 0;
  for (const { path, oid } of files) {
    const start = batch.indexOf(10, at) + 1;
    const [id, type, size] = batch.toString('latin1', at, start - 1).split(' ');
    if (start === 0 || id !== oid || type !== 'blob') throw new Error(`git cat-file did not give the content of ${path}`);
    const end = start + Number(size);
    if (batch.subarray(start, Math.min(end, start + BINARY_BYTES)).includes(0)) binaries.add(path);
    at = end + 1;
  }
  return binaries;
}

// Each changed text file the engine did not read is an item.
// The changed files the engine must read: text files, less the quieting files the scan removes.
export function toRead({ changed, binaries }) {
  return changed.filter(({ path, kind }) => kind === 'file' && !binaries.has(path) && !QUIETING.has(path.split('/').pop())).map(({ path }) => path);
}

export function notRead(changes, scanned) {
  return toRead(changes).filter((path) => !scanned.has(path)).map((path) => ({ file: path, message: `not read: ${path}` }));
}

export function copyItem(copy, words) {
  if (copy === null || copy === undefined) return [];
  return Buffer.compare(Buffer.from(copy), Buffer.from(words)) === 0 ? [] : [{ file: COPY_FILE, message: `${COPY_FILE} is not the copy of the scan's cloud words` }];
}

// ---------- the engine's run ----------

// One file as an --include pattern: anchored at the checkout's root, every glob character and space
// escaped, so it matches that path and no other. The engine's patterns take no escaped backslash
// (read 15 Dec), so a backslash is any one character: at worst an unchanged file of the same shape
// is read too, and the baseline drops its ties as not new.
export const includeOf = (path) => `/${path.replace(/[\\*?[\] ]/g, (c) => (c === '\\' ? '?' : `\\${c}`))}`;

// The engine's one container run, every argument after the container engine's own command: the
// workflow step's, as test/security-scan-cloud-ties-workflow.test.mjs holds, and read.mjs's. The
// Semgrep job's own settings, with git's rename following off, so every tie in a moved file is
// reported and judged here; the rules read from --out and the answer written there. `includes` are
// the words prepare wrote, which narrow the engine's walk; `name` and `maxTargetBytes` are read.mjs's.
export function engineRun({ target, out, baseline, includes = [], image = SEMGREP_IMAGE, maxTargetBytes = 0, name }) {
  return [
    'run', '--rm', ...(name ? ['--name', name] : []),
    '-v', `${target}:${MOUNT}`, '-v', `${out}:${OUT_MOUNT}`, '-w', MOUNT,
    '-e', 'SEMGREP_SEND_METRICS=off',
    '-e', 'GIT_CONFIG_COUNT=2', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', `GIT_CONFIG_VALUE_0=${MOUNT}`,
    '-e', 'GIT_CONFIG_KEY_1=diff.renames', '-e', 'GIT_CONFIG_VALUE_1=false',
    image,
    'semgrep', 'scan', '--config', `${OUT_MOUNT}/${OUT.rules}`, '--baseline-commit', baseline,
    '--max-target-bytes', String(maxTargetBytes), '--disable-nosem', '--no-git-ignore', '--metrics', 'off',
    '--json', '--output', `${OUT_MOUNT}/${OUT.answer}`,
    ...includes,
  ];
}

// ---------- the two commands ----------

const mustOf = (git) => (args, options) => {
  const result = git(args, options);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} ended with exit ${result.status}: ${String(result.stderr || '').trim().slice(0, 300)}`);
  return result.stdout;
};
const showOf = (git) => (sha, path) => (git(['cat-file', '-e', `${sha}:${path}`]).status === 0 ? mustOf(git)(['show', `${sha}:${path}`]) : null);

// What the change is, read through git as person-tokens.mjs reads it: both commits checked, their
// merge base, the policy at the base (so a change never lets itself in), every file the head holds
// that the change touches, and the copy of words.json at the head. `git(args, { input, buffer })`
// returns { status, stdout, stderr }, its stdout a Buffer when `buffer` is true.
export function readInputs(git, base, head, wordsText) {
  const must = mustOf(git);
  const show = showOf(git);
  const notes = [];
  for (const [name, sha] of [['base', base], ['head', head]]) {
    if (!SHA.test(String(sha || ''))) throw new Error(`the ${name} commit "${String(sha || '').slice(0, 80)}" is not a commit id`);
    must(['cat-file', '-e', `${sha}^{commit}`]);
  }
  const mergeBase = must(['merge-base', base, head]).trim();
  const words = readWords(Buffer.from(wordsText).toString('utf8'));
  let policy;
  try {
    policy = readPolicy(show(base, POLICY_FILE), words);
  } catch (error) {
    throw new Error(`the policy at the base cannot be read: ${error.message}`);
  }
  // diff-tree reads none of the checkout's diff settings but the rename limit, so that and the
  // similarity are named here. Only a file the change deletes can be a rename's old path, and for one
  // new file.
  const { changed, moves } = changesOf(must(['diff-tree', '-r', '--raw', '-z', '--no-abbrev', '--find-renames=50%', '-l1000',
    '--ignore-submodules=none', '--diff-filter=d', mergeBase, head]));
  const binaries = binariesOf(must, changed);
  if (changed.some(({ path }) => path === POLICY_FILE)) {
    notes.push(`this change writes ${POLICY_FILE}; it is read from the base commit, so its edits apply to later changes, never to this one`);
  }
  const copy = show(head, COPY_FILE);
  return { mergeBase, words, policy, changed, moves, binaries, notes, items: copyItem(copy === null ? null : Buffer.from(copy), wordsText) };
}

function gitIn(target) {
  // A GIT_* variable from the caller would point git elsewhere.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  return (args, { input, buffer = false } = {}) =>
    spawnSync('git', ['-C', target, ...args], { env, input, maxBuffer: 1024 * 1024 * 1024, encoding: buffer ? 'buffer' : 'utf8' });
}

// Checks the head out with every file as the commit holds it. The engine reads the checkout, and a
// .gitattributes of the change could have git write a file there in another encoding, so the
// repository's own attributes file, which outranks every .gitattributes, turns each conversion off,
// and every file is written anew, whatever the checkout held. The file stays for the engine's own
// checkout of the base; one holding anything else is a person's, never overwritten.
function checkoutAsCommitted(must, target, head) {
  const file = resolve(target, must(['rev-parse', '--git-path', 'info/attributes']).trim());
  if (existsSync(file) && readFileSync(file, 'utf8') !== AS_COMMITTED) throw new Error(`${file} holds attributes of its own, which the guard would replace`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, AS_COMMITTED);
  must(['checkout', '--quiet', '--force', '--detach', head]);
  must(['read-tree', '--empty']);
  must(['reset', '--quiet', '--hard', head]);
}

function removeQuieting(dir, root) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!(dir === root && entry.name === '.git')) removeQuieting(path, root);
    } else if (QUIETING.has(entry.name)) {
      rmSync(path, { force: true });
    }
  }
}

function option(argv, name) {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : undefined;
}

function targetOf(argv) {
  const named = option(argv, 'target');
  if (!named || !existsSync(named)) throw new Error('--target names no checkout');
  return resolve(named);
}

const within = (root, path) => {
  const rest = relative(root, path);
  return rest !== '' && !isAbsolute(rest) && rest.split(sep)[0] !== '..';
};

// --out, made if missing: inside GITHUB_WORKSPACE when that is set, where it really lies, since the
// runner's container engine may see no other folder. Its parent is read first, so nothing is
// made outside.
export function outOf(argv, workspace) {
  const named = option(argv, 'out');
  if (!named) throw new Error('--out names no folder');
  const out = resolve(named);
  const refuse = () => new Error(`--out ${out} lies outside GITHUB_WORKSPACE (${workspace}), where the engine's container would find nothing`);
  if (workspace) {
    const [root, parent] = [realpathSync(workspace), dirname(out)];
    if (!existsSync(parent) || !(realpathSync(parent) === root || within(root, realpathSync(parent)))) throw refuse();
  }
  mkdirSync(out, { recursive: true });
  if (workspace && !within(realpathSync(workspace), realpathSync(out))) throw refuse();
  return out;
}

// The first step. Throws only when --out is refused; anything else it records for judge to say.
export function prepare(argv, env = process.env) {
  const out = outOf(argv, env.GITHUB_WORKSPACE);
  // A folder kept from an earlier run never hands judge an old answer.
  for (const name of Object.values(OUT)) rmSync(join(out, name), { force: true });
  let change;
  try {
    const target = targetOf(argv);
    const [base, head] = [option(argv, 'base'), option(argv, 'head')];
    const git = gitIn(target);
    const must = mustOf(git);
    const { mergeBase, words, policy, changed, binaries } = readInputs(git, base, head, readFileSync(WORDS_PATH));

    // The throwaway checkout: the head, its quieting files removed, an empty .semgrepignore.
    if (must(['status', '--porcelain', '--untracked-files=normal']).trim() !== '') throw new Error('the checkout holds changes nothing has committed; the guard commits on top of it and would lose them');
    checkoutAsCommitted(must, target, head);
    removeQuieting(target, target);
    writeFileSync(join(target, '.semgrepignore'), '');
    must(['add', '--all', '--force', '--', '.semgrepignore']);
    must(['add', '--update']);
    if (must(['status', '--porcelain', '--untracked-files=no']).trim() !== '') {
      must(['-c', 'user.name=cloud-ties', '-c', 'user.email=cloud-ties@localhost', '-c', 'commit.gpgsign=false',
        'commit', '--quiet', '--no-verify', '--message', "cloud-ties: remove the change's own ignore files before scanning"]);
    }

    writeFileSync(join(out, OUT.rules), JSON.stringify(semgrepConfig(judgeOf(words, policy).table)));
    writeFileSync(join(out, OUT.baseline), mergeBase);
    // With no text file the change touches to read, no includes file: the engine is not started.
    // Otherwise it walks the checkout, narrowed to those files by anchored --include patterns, and is
    // named no file: the pinned engine reads a named file whatever --max-target-bytes says (read
    // 15 Dec), so a skip the engine makes would never reach the coverage check, while an unnarrowed
    // walk reads the whole tree on every change. A list that would overflow a command line leaves
    // the includes empty, and the engine walks the whole checkout.
    const reading = toRead({ changed, binaries });
    if (reading.length) {
      const includes = reading.flatMap((path) => ['--include', includeOf(path)]);
      const fits = includes.reduce((sum, word) => sum + word.length + 1, 0) <= 1_000_000;
      writeFileSync(join(out, OUT.includes), fits ? includes.map((word) => `${word}\0`).join('') : '');
    }
    change = { base, head };
  } catch (error) {
    change = { error: error.message };
  }
  writeFileSync(join(out, OUT.change), `${JSON.stringify(change)}\n`);
  return change;
}

// The engine's answer, read from --out: its exit code first, then its JSON.
function answerOf(out, table) {
  const read = (name) => (existsSync(join(out, name)) ? readFileSync(join(out, name), 'utf8') : null);
  const code = read(OUT.exit)?.trim() ?? null;
  if (code !== '0' && code !== '1') throw new Error(code === null ? 'the engine left no exit code' : `the engine exited ${code.slice(0, 40)}`);
  const text = read(OUT.answer);
  if (!text?.trim()) throw new Error("the engine's answer is missing or empty");
  return readSemgrepOutput(text, table);
}

// The last step. Returns { items, notes, read } and never throws for a scan that did not run:
// that is an item.
export function judgeChange(argv) {
  const items = [];
  const notes = [];
  const read = {};
  try {
    const target = targetOf(argv);
    const named = option(argv, 'out');
    if (!named) throw new Error('--out names no folder');
    const out = resolve(named);
    let change;
    try {
      change = JSON.parse(readFileSync(join(out, OUT.change), 'utf8'));
    } catch {
      throw new Error(`guard.mjs prepare left no record in ${out}`);
    }
    if (change.error !== undefined) throw new Error(String(change.error));
    const git = gitIn(target);
    const wordsText = readFileSync(WORDS_PATH);
    const inputs = readInputs(git, change.base, change.head, wordsText);
    const { mergeBase, words, policy, moves, binaries } = inputs;
    Object.assign(read, { base: change.base, mergeBase, head: change.head });
    notes.push(...inputs.notes);
    items.push(...inputs.items);
    const { table, isItem } = judgeOf(words, policy);
    const output = toRead(inputs).length ? answerOf(out, table) : { findings: [], scanned: new Set(), errors: [] };
    const engine = engineErrors(output.errors);
    notes.push(...engine.notes);
    items.push(...engine.items);
    const show = showOf(git);
    const cache = new Map();
    const linesAt = (sha) => (path) => {
      const id = `${sha}:${path}`;
      if (!cache.has(id)) cache.set(id, show(sha, path)?.split(/\r?\n/) ?? null);
      return cache.get(id);
    };
    items.push(...judge({ findings: output.findings, table, isItem, linesOf: linesAt(change.head), baseLinesOf: linesAt(mergeBase), moves, binaries }));
    items.push(...notRead(inputs, output.scanned));
  } catch (error) {
    items.push({ message: `the scan did not run: ${error.message}` });
  }
  return { items, notes, read };
}

const escapeData = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

export function annotation(level, item) {
  const properties = [item.file && `file=${escapeProperty(item.file)}`, item.line && `line=${item.line}`, 'title=cloud-ties'].filter(Boolean).join(',');
  return `::${level} ${properties}::${escapeData(item.message)}`;
}

function main([command, ...argv]) {
  if (command === 'prepare') {
    try {
      const change = prepare(argv);
      console.log(change.error === undefined ? `cloud-ties: prepared base ${change.base}, head ${change.head}` : `cloud-ties: could not prepare the change: ${change.error}`);
      return 0;
    } catch (error) {
      console.log(`::error title=cloud-ties::${escapeData(error.message)}`);
      return 1;
    }
  }
  if (command !== 'judge') {
    console.error('usage: guard.mjs prepare --target <checkout> --base <commit> --head <commit> --out <folder> | judge --target <checkout> --out <folder>');
    return 2;
  }
  const mode = cloudTiesMode(process.env.CLOUD_TIES_MODE, process.env.SECURITY_SCAN_MODE);
  const { items, notes, read } = judgeChange(argv);
  console.log(`cloud-ties: base ${read.base ?? 'unread'}, merge base ${read.mergeBase ?? 'unread'}, head ${read.head ?? 'unread'}`);
  for (const note of [...mode.notes, ...notes]) console.log(`::notice title=cloud-ties::${escapeData(note)}`);
  const level = mode.blocking ? 'error' : 'warning';
  for (const item of items) console.log(annotation(level, item));
  const last = `cloud-ties would block: ${items.length}`;
  console.log(last);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${last}\n`);
  return mode.blocking && items.length > 0 ? 1 : 0;
}

const invoked = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) process.exitCode = main(process.argv.slice(2));
