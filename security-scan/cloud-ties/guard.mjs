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
// It works on a throwaway checkout: it checks out the head as the commit holds it, whatever the
// change's .gitattributes says, removes the change's quieting files, writes an empty .semgrepignore
// and commits that on top, as the Semgrep job does. It refuses a
// checkout holding changes nothing has committed, so a local run never loses work.
//
// Reporting only until CLOUD_TIES_MODE and SECURITY_SCAN_MODE both read blocking: then it exits 1
// on any item. A scan that cannot run, or does not finish inside --engine-seconds, is an item.
//
// usage: guard.mjs --target <checkout> --base <commit> --head <commit>
//          [--engine-seconds <n>] [--max-target-bytes <n>] [--run <id>]

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readMode } from '../decide.mjs';

// The Semgrep job's own image text (security-scan.yml), held equal by the test.
export const SEMGREP_IMAGE = 'semgrep/semgrep:1.182.0@sha256:4a34048c04fef049f71665047f074cffb00cc3d89482f965a5cd151d589237af';
export const WORDS_PATH = fileURLToPath(new URL('./words.json', import.meta.url));
export const POLICY_FILE = '.github/cloud-ties.json';
export const COPY_FILE = '.github/cloud-words.json';
export const MOUNT = '/src';
export const ENGINE_SECONDS = 720;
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

const EMPTY_POLICY = Object.freeze({ neverRead: [], places: [], guards: [], homes: [], counter: null });

// A repository's own policy: what is true only there. Read at the base commit.
export function readPolicy(text, words) {
  if (text === null || text === undefined) return EMPTY_POLICY;
  let policy;
  try {
    policy = JSON.parse(text);
  } catch (error) {
    throw new Error(`${POLICY_FILE} is not JSON: ${error.message}`);
  }
  checkKeys(policy, ['about', 'neverRead', 'places', 'guards', 'homes', 'counter'], POLICY_FILE);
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
  let counter = null;
  if (policy.counter !== undefined) {
    checkKeys(policy.counter, ['command', 'image', 'reason'], `${POLICY_FILE}'s counter`);
    const { command, image } = policy.counter;
    if (!isText(command) || !command.includes('{sha}') || command.trim().split(/\s+/)[0] !== 'node') {
      throw new Error(`${POLICY_FILE}'s counter command must start with node and hold {sha}`);
    }
    if (!isText(image) || !/^[^\s@]+@sha256:[0-9a-f]{64}$/.test(image)) throw new Error(`${POLICY_FILE}'s counter image is not pinned by its digest`);
    counter = { command, image };
  }
  return { neverRead, places, guards, homes, counter };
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

// Each new finding the predicates leave standing. `linesOf(path)` reads a file's lines at the head,
// `baseLinesOf(path)` at the merge base; `moves` maps a renamed file to its old path. A
// finding in a moved file stands unless the old file held a line of the same trimmed text that was
// an item there too: a tie moved from outside a place to outside a place. Each such old line excuses
// one new line, the first in the file, and is then used up.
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
    return { level: typeof error.level === 'string' ? error.level : 'error', message: String(error.message ?? error.type ?? 'no message').slice(0, 300) };
  });
  return { findings, scanned: new Set(json.paths.scanned.map(clean)), errors };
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

// ---------- the standing no-drift reading ----------

const key = ({ path, line, part }) => `${path}\0${line}\0${part}`;

// The counter's JSON lines, one { path, line, part } each; anything else is a malformed line.
export function parseCounterLines(stdout) {
  return String(stdout).split('\n').filter((line) => line.trim() !== '').map((line) => {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      entry = null;
    }
    if (!isObject(entry) || !isText(entry.path) || !Number.isInteger(entry.line) || entry.line < 1 || !isText(entry.part)) {
      throw new Error(`the counter printed a malformed line: ${line.slice(0, 120)}`);
    }
    return { path: entry.path, line: entry.line, part: entry.part };
  });
}

// One comparison, both ways, on path, line and part; counts are never compared on their own.
// `engine`: the engine's lines; `counter`: { code, stdout } of the counter's run.
export function driftItems(engine, counter, scanned = null) {
  if (counter.code !== 0) return { ran: false, items: [{ message: `the counter did not run: it exited ${counter.code}${counter.why ? ` (${counter.why})` : ''}` }] };
  let lines;
  try {
    lines = parseCounterLines(counter.stdout);
  } catch (error) {
    return { ran: false, items: [{ message: `the counter did not run: ${error.message}` }] };
  }
  const engineKeys = new Map(engine.map((entry) => [key(entry), entry]));
  const counterKeys = new Map(lines.map((entry) => [key(entry), entry]));
  const items = [];
  for (const [id, entry] of engineKeys) if (!counterKeys.has(id)) items.push({ file: entry.path, line: entry.line, message: `the matchers disagree: ${entry.path}:${entry.line} ${entry.part} (Semgrep only)` });
  for (const [id, entry] of counterKeys) if (!engineKeys.has(id)) items.push({ file: entry.path, line: entry.line, message: `the matchers disagree: ${entry.path}:${entry.line} ${entry.part} (counter only)` });
  if (scanned) {
    for (const path of new Set(lines.map((entry) => entry.path))) if (!scanned.has(path)) items.push({ file: path, message: `not read: ${path}` });
  }
  return { ran: true, items, engineCount: engineKeys.size, counterCount: counterKeys.size };
}

// The engine's side: every hit of a readiness rule on a file the tree lists (never .git/, which the
// empty .semgrepignore lets it read), onlyIn alone applied.
export function engineLines(findings, table, tracked) {
  return findings
    .filter(({ path, rule }) => tracked.has(path) && (!table[rule].onlyIn || table[rule].onlyIn.test(path)))
    .map(({ path, line, rule }) => ({ path, line, part: table[rule].part }));
}

// ---------- the containers ----------

// One file as an --include pattern: anchored at the checkout's root, every glob character and space
// escaped, so it matches that path and no other. The engine's patterns take no escaped backslash
// (read 15 Dec), so a backslash is any one character: at worst an unchanged file of the same shape
// is read too, and the baseline drops its ties as not new.
export const includeOf = (path) => `/${path.replace(/[\\*?[\] ]/g, (c) => (c === '\\' ? '?' : `\\${c}`))}`;

// The Semgrep job's own docker run settings (security-scan.yml), with git's rename following off,
// so every tie in a moved file is reported and judged here. `targets`, when given, are the
// files read, so the engine never walks the rest of the checkout or its .git/. `includes`, when
// given, narrow the engine's own walk, which still applies its filters.
export function semgrepArgs({ name, target, rulesDir, baseline, maxTargetBytes = 0, targets = [], includes = [] }) {
  return [
    'run', '--rm', '--name', name,
    '-v', `${target}:${MOUNT}`, '-v', `${rulesDir}:/rules:ro`, '-w', MOUNT,
    '-e', 'SEMGREP_SEND_METRICS=off',
    '-e', 'GIT_CONFIG_COUNT=2', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', `GIT_CONFIG_VALUE_0=${MOUNT}`,
    '-e', 'GIT_CONFIG_KEY_1=diff.renames', '-e', 'GIT_CONFIG_VALUE_1=false',
    SEMGREP_IMAGE,
    'semgrep', 'scan', '--config', '/rules/rules.yml',
    ...(baseline ? ['--baseline-commit', baseline] : []),
    '--max-target-bytes', String(maxTargetBytes), '--disable-nosem', '--no-git-ignore', '--metrics', 'off', '--json',
    ...includes.flatMap((pattern) => ['--include', pattern]),
    ...(targets.length ? ['--', ...targets] : []),
  ];
}

// The counter a base policy declares, in the node image it pins: no network, no Docker socket, no
// environment, the checkout read-only and nothing else mounted, as the checkout's own user.
export function counterArgs({ name, target, image, command, sha, uid, gid }) {
  const argv = command.trim().split(/\s+/).map((word) => word.replaceAll('{sha}', sha));
  return ['run', '--rm', '--name', name, '--network', 'none', '--user', `${uid}:${gid}`, '-v', `${target}:${MOUNT}:ro`, '-w', MOUNT, image, ...argv];
}

function stopContainer(name) {
  spawnSync('docker', ['rm', '--force', name], { stdio: 'ignore', timeout: 60_000 });
}

// One container, stopped and removed when the run's deadline passes.
export function runContainer(args, deadline) {
  const name = args[args.indexOf('--name') + 1];
  return new Promise((resolve) => {
    const left = deadline - Date.now();
    if (left <= 0) return resolve({ timedOut: true, code: null, stdout: '', stderr: '' });
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    let timedOut = false;
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      stopContainer(name);
      child.kill('SIGKILL');
    }, left);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ timedOut, code: null, stdout: '', stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) stopContainer(name);
      resolve({ timedOut, code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

// ---------- the run ----------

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

class DidNotFinish extends Error {}

function gitIn(target, deadline) {
  // A GIT_* variable from the caller would point git elsewhere.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  return (args, { input, buffer = false } = {}) => {
    const left = deadline - Date.now();
    if (left <= 0) throw new DidNotFinish('the deadline passed while git ran');
    const result = spawnSync('git', ['-C', target, ...args], { env, input, timeout: left, maxBuffer: 1024 * 1024 * 1024, encoding: buffer ? 'buffer' : 'utf8' });
    if (result.error?.code === 'ETIMEDOUT') throw new DidNotFinish('the deadline passed while git ran');
    return result;
  };
}

// Checks the head out with every file as the commit holds it. The engine reads the checkout, and a
// .gitattributes of the change could have git write a file there in another encoding, so the
// repository's own attributes file, which outranks every .gitattributes, turns each conversion off,
// and every file is written anew, whatever the checkout held. Returns what puts that file back.
function checkoutAsCommitted(must, target, head) {
  const file = resolve(target, must(['rev-parse', '--git-path', 'info/attributes']).trim());
  const before = existsSync(file) ? readFileSync(file) : null;
  const restore = () => (before === null ? rmSync(file, { force: true }) : writeFileSync(file, before));
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, AS_COMMITTED);
    must(['checkout', '--quiet', '--force', '--detach', head]);
    must(['read-tree', '--empty']);
    must(['reset', '--quiet', '--hard', head]);
  } catch (error) {
    restore();
    throw error;
  }
  return restore;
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

function option(argv, name, fallback) {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
}

// The whole reading. Returns { items, notes, read, drift } and never throws for a scan that cannot
// run: that is an item.
export async function scan(argv, env = process.env, started = Date.now()) {
  const items = [];
  const notes = [];
  const read = {};
  let drift = null;
  const seconds = Number(option(argv, 'engine-seconds', String(ENGINE_SECONDS)));
  const deadline = started + (Number.isFinite(seconds) && seconds > 0 ? seconds : ENGINE_SECONDS) * 1000;
  const run = option(argv, 'run', env.GITHUB_RUN_ID ? `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT || 1}` : randomBytes(4).toString('hex'));
  const rulesDir = mkdtempSync(join(tmpdir(), 'cloud-ties-rules-'));
  let restoreAttributes = () => {};
  try {
    if (!/^[A-Za-z0-9_.-]+$/.test(run)) throw new Error(`--run "${String(run).slice(0, 40)}" is not a plain name`);
    const named = option(argv, 'target');
    const base = option(argv, 'base');
    const head = option(argv, 'head');
    if (!named || !existsSync(named)) throw new Error('--target names no checkout');
    // Absolute: docker reads a relative mount source as a volume's name and mounts that empty volume.
    const target = resolve(named);
    const maxTargetBytes = Number(option(argv, 'max-target-bytes', '0'));
    if (!Number.isInteger(maxTargetBytes)) throw new Error('--max-target-bytes is not a whole number');
    const git = gitIn(target, deadline);
    const must = mustOf(git);
    const show = showOf(git);
    const wordsText = readFileSync(WORDS_PATH);
    const { mergeBase, words, policy, changed, moves, binaries, notes: noted, items: found } = readInputs(git, base, head, wordsText);
    Object.assign(read, { base, mergeBase, head });
    notes.push(...noted);
    items.push(...found);

    // The throwaway checkout: the head, its quieting files removed, an empty .semgrepignore.
    if (must(['status', '--porcelain']).trim() !== '') throw new Error('the checkout holds changes nothing has committed; the guard commits on top of it and would lose them');
    restoreAttributes = checkoutAsCommitted(must, target, head);
    removeQuieting(target, target);
    writeFileSync(join(target, '.semgrepignore'), '');
    must(['add', '--all', '--force', '--', '.semgrepignore']);
    must(['add', '--update']);
    if (must(['status', '--porcelain', '--untracked-files=no']).trim() !== '') {
      must(['-c', 'user.name=cloud-ties', '-c', 'user.email=cloud-ties@localhost', '-c', 'commit.gpgsign=false',
        'commit', '--quiet', '--no-verify', '--message', "cloud-ties: remove the change's own ignore files before scanning"]);
    }

    const { table, isItem } = judgeOf(words, policy);
    writeFileSync(join(rulesDir, 'rules.yml'), JSON.stringify(semgrepConfig(table)));
    // With no text file the change touches to read, the engine is not started.
    // Otherwise it walks the checkout, narrowed to those files by anchored --include patterns, and is
    // named no file: the pinned engine reads a named file whatever --max-target-bytes says (read
    // 15 Dec), so a skip the engine makes would never reach the coverage check below, while an
    // unnarrowed walk reads the whole tree on every change. A list that would overflow a command
    // line walks the whole checkout.
    let output = { findings: [], scanned: new Set(), errors: [] };
    const reading = toRead({ changed, binaries });
    if (reading.length) {
      const includes = reading.map(includeOf);
      const fits = includes.reduce((sum, pattern) => sum + pattern.length + 11, 0) <= 1_000_000;
      const engine = await runContainer(semgrepArgs({ name: `cloud-ties-semgrep-${run}`, target, rulesDir, baseline: mergeBase, maxTargetBytes, includes: fits ? includes : [] }), deadline);
      if (engine.timedOut) throw new DidNotFinish(`the engine was stopped at ${seconds} seconds`);
      if (engine.code !== 0 && engine.code !== 1) throw new Error(`the engine exited ${engine.code}: ${engine.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`);
      output = readSemgrepOutput(engine.stdout, table);
    }
    for (const error of output.errors) {
      if (error.level === 'warn') notes.push(`the engine warned: ${error.message}`);
      else items.push({ message: `the engine reported an error: ${error.message}` });
    }
    const cache = new Map();
    const linesAt = (sha) => (path) => {
      const id = `${sha}:${path}`;
      if (!cache.has(id)) cache.set(id, show(sha, path)?.split(/\r?\n/) ?? null);
      return cache.get(id);
    };
    items.push(...judge({ findings: output.findings, table, isItem, linesOf: linesAt(head), baseLinesOf: linesAt(mergeBase), moves, binaries }));
    items.push(...notRead({ changed, binaries }, output.scanned));

    if (policy.counter) {
      const readiness = rulesOf(words, words.selections.readiness);
      writeFileSync(join(rulesDir, 'rules.yml'), JSON.stringify(semgrepConfig(readiness)));
      const owner = statSync(target);
      const tracked = new Set(must(['ls-tree', '-r', '-z', '--full-tree', head]).split('\0').filter(Boolean)
        .map((entry) => entry.split('\t')).filter(([meta]) => /^100(?:644|755) blob /.test(meta)).map(([, path]) => path));
      // The tree's files as the engine's targets, unless they would overflow a command line: then
      // the whole checkout, and the engine's findings are kept on the tree's files alone.
      const present = [...tracked].filter((path) => !QUIETING.has(path.split('/').pop()));
      const listed = present.reduce((sum, path) => sum + path.length + 1, 0) <= 1_000_000 ? present : [];
      const [whole, counter] = await Promise.all([
        runContainer(semgrepArgs({ name: `cloud-ties-semgrep-${run}-whole`, target, rulesDir, targets: listed }), deadline),
        runContainer(counterArgs({ name: `cloud-ties-counter-${run}`, target, image: policy.counter.image, command: policy.counter.command, sha: head, uid: owner.uid, gid: owner.gid }), deadline),
      ]);
      if (whole.timedOut || counter.timedOut) throw new DidNotFinish(`the no-drift reading was stopped at ${seconds} seconds`);
      if (whole.code !== 0 && whole.code !== 1) throw new Error(`the engine's whole-tree reading exited ${whole.code}: ${whole.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`);
      const wholeOutput = readSemgrepOutput(whole.stdout, readiness);
      const why = counter.code === 0 ? '' : counter.stderr.trim().split('\n').slice(-2).join(' ').slice(0, 200);
      drift = driftItems(engineLines(wholeOutput.findings, readiness, tracked), { code: counter.code, stdout: counter.stdout, why }, wholeOutput.scanned);
      items.push(...drift.items);
    }
  } catch (error) {
    if (error instanceof DidNotFinish) items.push({ message: `the scan did not finish: ${error.message}` });
    else items.push({ message: `the scan did not run: ${error.message}` });
  } finally {
    restoreAttributes();
    rmSync(rulesDir, { recursive: true, force: true });
  }
  return { items, notes, read, drift };
}

const escapeData = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

export function annotation(level, item) {
  const properties = [item.file && `file=${escapeProperty(item.file)}`, item.line && `line=${item.line}`, 'title=cloud-ties'].filter(Boolean).join(',');
  return `::${level} ${properties}::${escapeData(item.message)}`;
}

async function main() {
  const started = Date.now();
  const mode = cloudTiesMode(process.env.CLOUD_TIES_MODE, process.env.SECURITY_SCAN_MODE);
  const { items, notes, read, drift } = await scan(process.argv.slice(2), process.env, started);
  console.log(`cloud-ties: base ${read.base ?? 'unread'}, merge base ${read.mergeBase ?? 'unread'}, head ${read.head ?? 'unread'}`);
  for (const note of [...mode.notes, ...notes]) console.log(`::notice title=cloud-ties::${escapeData(note)}`);
  if (drift?.ran) console.log(`cloud-ties: the no-drift reading read both sides: Semgrep ${drift.engineCount} line(s), counter ${drift.counterCount} line(s)`);
  const level = mode.blocking ? 'error' : 'warning';
  for (const item of items) console.log(annotation(level, item));
  const last = `cloud-ties would block: ${items.length}`;
  console.log(last);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${last}\n`);
  return mode.blocking && items.length > 0 ? 1 : 0;
}

const invoked = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) process.exitCode = await main();
