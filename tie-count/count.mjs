#!/usr/bin/env node
// Tie count: refuses a change that raises, for any cloud, the number of lines tied to that one cloud.
//
// WHAT IS READ. Every file git tracks at two commits of the calling repository: the change's head and
// where it meets the branch it targets (git merge-base), so a line the target took in or out after
// the change began is never called the change's own. Files are read through `git ls-tree` and
// `git cat-file --batch`, so the same commit always gives the same reading whatever the working copy
// holds. Not read: binaries, prose, documents, tests and their inputs, lock files, ledgers, and the
// files a repository's entry in folders.json names as unread (UNREAD_PATHS below).
//
// WHAT COUNTS. A line holding one cloud's words (table.json, every group) counts once for that cloud;
// a line naming two clouds counts for both. Comments do not count, read by each kind of file's own
// marks (COMMENT_MARKS). A line inside a cloud's own folder (folders.json) does not count for any
// cloud; another cloud's words there count as crossed. A folder is a cloud's own only while it is a
// real boundary: a setup folder that code outside it imports, or a plug that code outside it reaches
// other than through its family's named wrapper, counts in full, and so does a plug with no tested
// sibling beside it. A line a repository's named exceptions quote exactly does not count.
//
// THE VERDICT. Both commits are counted with one policy, the table and map handed in, so a widened
// table never reads as a change in the code. A count above the base's is refused, each new line named.
//
// WHAT IT CANNOT SEE. A word is matched as written; a cloud reached through a name built at run time
// or a library no word names is not counted, so the count is a floor. An import is read on one line,
// in JavaScript and TypeScript only, through import, export-from and require: a path handed to
// anything else, split over lines, or written in another language reaches a folder unseen.
//
// The line judging, comment marks, committed-file reading, plug rule and the Google and Amazon words
// are extracted from a move-readiness scan that reads one product's code; what that scan holds of
// one product alone (its production names, its database address, its migrations, its AI rules)
// stays with it.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The reading could not be taken: never a count of zero. */
export class NotRead extends Error {}

export const EXIT = { green: 0, red: 1, unread: 2 };

/**
 * Files never read, each with its reason. `suffix` ends the path, `segment` is a folder anywhere in
 * it, `inName` is part of the file's own name, `name` is the whole of it, `nameLike` a pattern the
 * whole of it matches.
 */
export const UNREAD_PATHS = [
  { suffix: '.md', reason: 'prose about the code, which a move does not change' },
  { segment: 'docs', reason: 'documents, which a move does not change' },
  { segment: '__tests__', reason: 'tests, which prove the code and do not run in it' },
  { segment: 'test', reason: 'tests, which prove the code and do not run in it' },
  { segment: 'tests', reason: 'tests, which prove the code and do not run in it' },
  { inName: '.test.', reason: 'tests, which prove the code and do not run in it' },
  { nameLike: '^test_[^/]*\\.py$', reason: 'Python tests, which prove the code and do not run in it' },
  { segment: 'test-utils', reason: 'test scaffolding, which does not run in the product' },
  { segment: 'fixtures', reason: 'test inputs, which plant ties on purpose' },
  { name: 'pnpm-lock.yaml', reason: 'a generated lock file; the manifest names what it locks' },
  { name: 'package-lock.json', reason: 'a generated lock file; the manifest names what it locks' },
  { name: 'yarn.lock', reason: 'a generated lock file; the manifest names what it locks' },
  { name: '.terraform.lock.hcl', reason: 'a generated lock file; the setup names what it locks' },
  { suffix: '.ledger', reason: 'ledgers: records of findings, which a move does not change' },
];

/**
 * Each kind of file's comment marks. The first entry whose `files` matches the path wins; a path
 * none matches takes `otherwise`.
 */
export const COMMENT_MARKS = {
  kinds: [
    { files: '\\.(?:[cm]?[jt]sx?|jsonc?)$', marks: ['//', '*', '/*'] },
    { files: '\\.sql$', marks: ['--'] },
    {
      files:
        '(?:\\.(?:ya?ml|sh|bash|tf|tfvars|hcl|toml|py|conf|ini|env|example)$|(?:^|/)Dockerfile[^/]*$|(?:^|/)\\.[^/]*ignore$|(?:^|/)CODEOWNERS$|^\\.husky/)',
      marks: ['#'],
    },
  ],
  otherwise: ['//', '#', '--', '*'],
};

/** A program whose imports are read, and the quoted path an import, export-from or require names. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/i;
const IMPORT_OF = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'`]([^"'`]+)["'`]/g;
/** A template's placeholder: a path holding one is read by its fixed text before it. */
const TEMPLATED = '${';
/** A test file inside a plug, as the plug rule reads one. */
const PLUG_TEST = { segment: '__tests__', inName: '.test.', nameLike: /^test_[^/]*\.py$/ };

export const TABLE_PATH = fileURLToPath(new URL('./table.json', import.meta.url));
export const FOLDERS_PATH = fileURLToPath(new URL('./folders.json', import.meta.url));

// ── Matching ─────────────────────────────────────────────────────────────────────────────────────

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text with A to Z lowered and nothing else, which is what a regular expression's `i` folds. */
const asciiLower = (text) => text.replace(/[A-Z]+/g, (upper) => upper.toLowerCase());
const LABEL_CHARACTER = /^[a-z0-9-]$/;
const PLACEHOLDER = '${';

/**
 * Does this line, already lowered, name the service at its own address or a regional one? From each
 * place its name stands, the labels after it are walked: each `.` either begins `.<domain>`, and the
 * line names it, or begins the next label. A template's placeholder is part of a label.
 */
function namesRegionalHost(lowered, { service, domain }) {
  const ending = `.${domain}`;
  for (let at = lowered.indexOf(service); at !== -1; at = lowered.indexOf(service, at + 1)) {
    let dot = at + service.length;
    while (lowered[dot] === '.') {
      if (lowered.startsWith(ending, dot)) return true;
      let end = dot + 1;
      for (;;) {
        if (LABEL_CHARACTER.test(lowered[end] ?? '')) end++;
        else if (lowered.startsWith(PLACEHOLDER, end)) {
          const close = lowered.indexOf('}', end + PLACEHOLDER.length);
          if (close === -1) break;
          end = close + 1;
        } else break;
      }
      if (end === dot + 1) break;
      dot = end;
    }
  }
  return false;
}

function compile(matcher) {
  let names;
  if (matcher.regionalHost !== undefined) {
    names = (line) => namesRegionalHost(asciiLower(line), matcher.regionalHost);
  } else {
    const regex =
      matcher.token !== undefined
        ? new RegExp(escapeRegExp(matcher.token), matcher.caseSensitive ? '' : 'i')
        : new RegExp(matcher.pattern ?? '(?!)', matcher.flags ?? '');
    names = (line) => regex.test(line);
  }
  return { names, onlyIn: matcher.onlyIn ? new RegExp(matcher.onlyIn.files) : null };
}

/**
 * The table's groups, compiled and gathered by cloud: every group, or the ones `groups` names. A
 * selection holds group names alone; a name the table does not hold is refused.
 * @param {object} table table.json's shape
 * @param {string[]} [groups]
 * @returns {{ cloud: string, parts: { part: string, matchers: ReturnType<typeof compile>[] }[] }[]}
 */
export function readTable(table, groups) {
  const names = groups ?? Object.keys(table.groups ?? {});
  const byCloud = new Map((table.clouds ?? []).map((cloud) => [cloud, []]));
  for (const name of names) {
    const group = table.groups?.[name];
    if (!group) throw new NotRead(`the table holds no group named ${name}`);
    if (!byCloud.has(group.cloud)) throw new NotRead(`group ${name} names a cloud the table does not list: ${group.cloud}`);
    for (const { part, matchers } of group.parts) {
      byCloud.get(group.cloud).push({ part, matchers: matchers.map(compile) });
    }
  }
  return [...byCloud].map(([cloud, parts]) => ({ cloud, parts }));
}

/** The first part of this cloud's words the line names, or null. */
function partOf(parts, line, path) {
  for (const { part, matchers } of parts) {
    if (matchers.some(({ names, onlyIn }) => (onlyIn === null || onlyIn.test(path)) && names(line))) return part;
  }
  return null;
}

// ── What a path is ──────────────────────────────────────────────────────────────────────────────

/** Is this path one the count never reads? */
export function isUnread(path, extra = []) {
  const segments = path.split('/');
  const name = segments[segments.length - 1] ?? '';
  const folders = segments.slice(0, -1);
  return (
    extra.some((rule) => rule.path === path) ||
    UNREAD_PATHS.some(
      (rule) =>
        (rule.suffix !== undefined && path.toLowerCase().endsWith(rule.suffix)) ||
        (rule.segment !== undefined && folders.includes(rule.segment)) ||
        (rule.inName !== undefined && name.includes(rule.inName)) ||
        (rule.name !== undefined && name === rule.name) ||
        (rule.nameLike !== undefined && new RegExp(rule.nameLike).test(name)),
    )
  );
}

const COMMENT_KINDS = COMMENT_MARKS.kinds.map(({ files, marks }) => ({ files: new RegExp(files, 'i'), marks }));

/** The comment marks of this kind of file. */
export function commentMarksFor(path) {
  return COMMENT_KINDS.find(({ files }) => files.test(path))?.marks ?? COMMENT_MARKS.otherwise;
}

/**
 * Is this line, already trimmed at its start, a comment under these marks? A `/*` opening the line
 * makes it one only when no code follows the comment's close on the same line.
 */
export function isCommentLine(trimmed, marks) {
  return marks.some((mark) =>
    mark === '/*'
      ? trimmed.startsWith('/*') && (!trimmed.includes('*/') || /\*\/\s*$/.test(trimmed))
      : trimmed.startsWith(mark),
  );
}

/**
 * The cloud folders a repository's entry names, as one function of a path: the folder it sits in
 * (ending `/`), the cloud that folder is (null for a shared folder), whether it is a plug and of
 * which family. A setup folder written with `<cloud>` takes its cloud from that segment, through
 * the map's names; a segment the names do not hold is no cloud's folder, so everything there counts.
 */
function placesOf(entry, names) {
  const setups = (entry.setup ?? []).map((setup) => {
    const at = setup.folder.indexOf('<cloud>');
    return {
      prefix: at === -1 ? setup.folder : setup.folder.slice(0, at),
      fixed: at === -1 ? setup.cloud : null,
      shared: new Set((setup.shared ?? []).map(({ name }) => name)),
    };
  });
  const families = entry.families ?? [];
  return (path) => {
    for (const { prefix, fixed, shared } of setups) {
      if (!path.startsWith(prefix)) continue;
      if (fixed) return { folder: prefix, cloud: fixed, family: null };
      const rest = path.slice(prefix.length).split('/');
      if (rest.length < 2) continue;
      const name = rest[0];
      if (shared.has(name)) return { folder: `${prefix}${name}/`, cloud: null, family: null };
      if (names[name]) return { folder: `${prefix}${name}/`, cloud: names[name], family: null };
    }
    for (const family of families) {
      if (!path.startsWith(family.path)) continue;
      const rest = path.slice(family.path.length).split('/');
      if (rest.length < 2 || !names[rest[0]]) continue;
      return { folder: `${family.path}${rest[0]}/`, cloud: names[rest[0]], family };
    }
    return null;
  };
}

/**
 * Every family's plugs with a test file under them, read from every tracked path, tests included:
 * a plug stands as its cloud's folder only while a sibling plug beside it is tested.
 */
function testedPlugs(all, families) {
  const tested = new Map();
  for (const family of families) {
    const names = new Set();
    for (const path of all) {
      if (!path.startsWith(family.path)) continue;
      const below = path.slice(family.path.length).split('/');
      if (below.length < 2) continue;
      const name = below[below.length - 1];
      if (below.slice(1, -1).includes(PLUG_TEST.segment) || name.includes(PLUG_TEST.inName) || PLUG_TEST.nameLike.test(name)) {
        names.add(below[0]);
      }
    }
    tested.set(family.path, names);
  }
  return tested;
}

/**
 * The folders a line's imports reach: a relative path read from the importing file's folder, a path
 * holding a template read by its fixed text before it (reaching every folder under that text), and
 * a bare path reaching every folder whose last two segments it holds.
 */
function reachedBy(line, importer, folders) {
  const reached = [];
  for (const [, named] of line.matchAll(IMPORT_OF)) {
    const cut = named.indexOf(TEMPLATED);
    const fixed = cut === -1 ? named : named.slice(0, cut);
    if (fixed.startsWith('.')) {
      const resolved = posix.normalize(posix.join(posix.dirname(importer), fixed));
      for (const folder of folders) {
        const reaches =
          cut === -1
            ? `${resolved}/`.startsWith(folder)
            : `${resolved}`.startsWith(folder) || folder.startsWith(resolved);
        if (reaches) reached.push(folder);
      }
    } else {
      const wrapped = `/${named}/`;
      for (const folder of folders) {
        const tail = folder.split('/').filter(Boolean).slice(-2).join('/');
        if (wrapped.includes(`/${tail}/`)) reached.push(folder);
      }
    }
  }
  return reached;
}

// ── Reading a commit ─────────────────────────────────────────────────────────────────────────────

/** Git with no inherited GIT_* variable, so the repository read is the one named. */
function git(root, args, { input, env: extra = {}, maxBuffer } = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) if (!name.startsWith('GIT_')) env[name] = value;
  const run = spawnSync('git', ['-C', root, ...args], {
    env: { ...env, GIT_TERMINAL_PROMPT: '0', ...extra },
    input,
    maxBuffer: maxBuffer ?? 64 * 1024 * 1024,
  });
  if (run.error) throw new NotRead(`git could not be run: ${run.error.message}`);
  return run;
}

function gitOut(root, args, options) {
  const run = git(root, args, options);
  if (run.status !== 0) {
    const said = String(run.stderr ?? '').trim().split('\n')[0] ?? '';
    throw new NotRead(`git ${args[0]} refused: ${said || `exit ${run.status}`}`);
  }
  return run.stdout;
}

function commitOf(root, at) {
  if (at.startsWith('-')) throw new NotRead(`no commit named ${at}`);
  const run = git(root, ['rev-parse', '--verify', '--quiet', `${at}^{commit}`]);
  const sha = String(run.stdout).trim();
  return run.status === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
}

/** Every tracked file the count reads at this commit, with its text, and every tracked path. */
function trackedFiles(root, sha, unread) {
  const listing = gitOut(root, ['ls-tree', '-r', '-l', '-z', '--full-tree', sha]).toString('utf8');
  const wanted = [];
  const all = [];
  for (const entry of listing.split('\0')) {
    if (!entry) continue;
    const tab = entry.indexOf('\t');
    const [mode, type, oid, size] = entry.slice(0, tab).trim().split(/\s+/);
    const path = entry.slice(tab + 1);
    if (type !== 'blob' || mode === '120000' || !oid) continue;
    all.push(path);
    if (isUnread(path, unread)) continue;
    wanted.push({ path, oid, size: Number(size) });
  }
  if (wanted.length === 0) return { files: [], all };
  const total = wanted.reduce((sum, { size }) => sum + size + 64, 0);
  const batch = gitOut(root, ['cat-file', '--batch'], {
    input: `${wanted.map(({ oid }) => oid).join('\n')}\n`,
    maxBuffer: total + 1024 * 1024,
  });
  const files = [];
  let at = 0;
  for (const { path } of wanted) {
    const headerEnd = batch.indexOf(0x0a, at);
    const header = batch.toString('utf8', at, headerEnd).split(' ');
    if (header[1] !== 'blob') throw new NotRead(`git cat-file could not read ${path}`);
    const size = Number(header[2]);
    const body = batch.subarray(headerEnd + 1, headerEnd + 1 + size);
    at = headerEnd + 1 + size + 1;
    if (body.subarray(0, 8000).includes(0)) continue;
    files.push({ path, text: body.toString('utf8') });
  }
  return { files, all };
}

/**
 * Read one commit: every counted line by cloud, and the crossed lines.
 * @param {{ root: string, at: string, table: object, entry: object, names: Record<string, string>, groups?: string[] }} options
 */
export function readTree({ root, at, table, entry, names, groups }) {
  const sha = commitOf(root, at);
  if (!sha) throw new NotRead(`no commit named ${at}`);
  const clouds = readTable(table, groups);
  const { files, all } = trackedFiles(root, sha, entry.unread ?? []);
  const placeOf = placesOf(entry, names);
  const families = entry.families ?? [];
  const tested = testedPlugs(all, families);

  const places = new Map(all.map((path) => [path, placeOf(path)]));
  const folders = [...new Set([...places.values()].filter(Boolean).map(({ folder }) => folder))];
  // A folder code outside it imports, but for its family's own wrapper, is no boundary.
  const reached = new Set();
  for (const { path, text } of files) {
    if (!CODE_FILE.test(path)) continue;
    const marks = commentMarksFor(path);
    for (const raw of text.split(/\r?\n/)) {
      const trimmed = raw.trimStart();
      if (trimmed === '' || isCommentLine(trimmed, marks)) continue;
      for (const folder of reachedBy(raw, path, folders)) {
        if (path.startsWith(folder)) continue;
        const family = families.find((f) => folder.startsWith(f.path));
        if (family && (family.wrappers ?? []).includes(path)) continue;
        reached.add(folder);
      }
    }
  }
  const standsApart = (place) => {
    if (!place || reached.has(place.folder)) return false;
    if (!place.family) return true;
    const plug = place.folder.slice(place.family.path.length, -1);
    return [...(tested.get(place.family.path) ?? [])].some((name) => name !== plug);
  };

  const exceptions = entry.exceptions ?? [];
  const held = new Set();
  const lines = Object.fromEntries([...clouds.map(({ cloud }) => [cloud, []]), ['crossed', []]]);
  for (const { path, text } of files) {
    const place = places.get(path);
    const apart = standsApart(place);
    const marks = commentMarksFor(path);
    const excepted = exceptions.filter((e) => e.path === path);
    text.split(/\r?\n/).forEach((raw, index) => {
      const trimmed = raw.trimStart();
      if (trimmed === '' || isCommentLine(trimmed, marks)) return;
      const code = raw.trim();
      const exception = excepted.find((e) => e.lines.includes(code));
      if (exception) {
        held.add(`${path}\n${code}`);
        return;
      }
      const site = { path, line: index + 1, text: raw };
      let crossed = null;
      for (const { cloud, parts } of clouds) {
        const part = partOf(parts, raw, path);
        if (part === null) continue;
        if (place?.cloud && cloud !== place.cloud && crossed === null) crossed = `${cloud} words (${part}) in ${place.cloud}'s folder`;
        if (!apart) lines[cloud].push({ ...site, part });
      }
      if (crossed) lines.crossed.push({ ...site, part: crossed });
    });
  }
  const notes = exceptions.flatMap((e) =>
    e.lines.filter((code) => !held.has(`${e.path}\n${code}`)).map((code) => `a named exception is not in this commit: ${e.path}: ${code}`),
  );
  return { sha, lines, notes };
}

/**
 * The lines at the head with no line of the same file and text at the base: a line both hold, as
 * many times as the base holds it, is not new wherever it moved in its file.
 */
export function newLines(head, base) {
  const held = new Map();
  const keyOf = (site) => `${site.path}\n${site.text.trim()}`;
  for (const site of base) held.set(keyOf(site), (held.get(keyOf(site)) ?? 0) + 1);
  return head.filter((site) => {
    const left = held.get(keyOf(site)) ?? 0;
    if (left === 0) return true;
    held.set(keyOf(site), left - 1);
    return false;
  });
}

// ── The base ─────────────────────────────────────────────────────────────────────────────────────

const mergeBase = (root, head, base) => {
  const run = git(root, ['merge-base', head, base]);
  const sha = String(run.stdout).trim();
  return run.status === 0 && sha ? sha : null;
};

/**
 * Where the head and the base meet. A checkout one commit deep holds neither the base nor the
 * history to it, so they are fetched from the remote, deeper each round, until the two meet. The
 * token, when one is handed in, travels in this one command's environment alone: nothing is written
 * to the checkout's settings.
 */
export function meetingPoint({ root, head, base, remote = 'origin', token = '' }) {
  const local = commitOf(root, base);
  const met = local && mergeBase(root, head, local);
  if (met) return met;
  const env = token
    ? {
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.extraheader',
        GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
      }
    : {};
  const fetch = (deep, refs) => {
    const run = git(root, ['fetch', '--no-tags', '--quiet', ...deep, remote, ...refs, `+${base}:refs/tie-count/base`], { env });
    if (run.status !== 0) {
      const said = String(run.stderr ?? '').trim().split('\n').pop() ?? '';
      throw new NotRead(`the base ${base} could not be fetched from ${remote}: ${said || `exit ${run.status}`}`);
    }
    return mergeBase(root, head, 'refs/tie-count/base');
  };
  const shallow = () => String(git(root, ['rev-parse', '--is-shallow-repository']).stdout).trim() === 'true';
  // A whole history needs the base alone; a depth there would cut it short.
  let found = shallow() ? null : fetch([], []);
  for (const depth of [50, 400, 3200]) if (found === null && shallow()) found = fetch([`--depth=${depth}`], [head]);
  if (found === null && shallow()) found = fetch(['--unshallow'], [head]);
  if (found) return found;
  throw new NotRead(`the head and the base ${base} share no commit`);
}

// ── The verdict ──────────────────────────────────────────────────────────────────────────────────

/** Repository text, flattened so it cannot open a line of the log, or a command, of its own. */
const shown = (text) => String(text).replace(/[\u0000-\u001f\u007f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

/**
 * Judge a change: the repository's entry, the head and the base where it meets the target, both read
 * with the one policy handed in. Says what it read and returns the exit.
 */
export function judge({ root, head = 'HEAD', base, remote, token, table, folders, repository, say = console.log }) {
  const [owner, name] = String(repository ?? '').split('/');
  const entry = owner === folders.owner ? folders.repositories?.[name] : undefined;
  if (!entry) {
    say(`tie-count: skipped: ${shown(repository)} is not mapped in folders.json, so nothing is judged until its folders are named there`);
    return EXIT.green;
  }
  if (!base) {
    say('tie-count: skipped: no base was named, so there is no change to judge (not a pull request or merge group)');
    return EXIT.green;
  }
  const headSha = commitOf(root, head);
  if (!headSha) throw new NotRead(`no commit named ${head}`);
  const at = meetingPoint({ root, head: headSha, base, remote, token });
  const read = (commit) => readTree({ root, at: commit, table, entry, names: folders.names });
  const now = read(headSha);
  const was = read(at);
  say(`tie-count: ${shown(repository)} at ${headSha.slice(0, 12)}, against where it meets ${shown(base)} (${at.slice(0, 12)})`);
  for (const note of now.notes) say(`note: ${shown(note)}`);
  const risen = [];
  for (const key of Object.keys(now.lines)) {
    const [here, there] = [now.lines[key].length, was.lines[key].length];
    say(`  ${key} ${there} at the base, ${here} here`);
    if (here > there) risen.push(key);
  }
  if (risen.length === 0) {
    say('tie-count: ok, no count rose');
    return EXIT.green;
  }
  for (const key of risen) {
    say(`refused: a new tie to one cloud: ${key} rose from ${was.lines[key].length} to ${now.lines[key].length}`);
    for (const site of newLines(now.lines[key], was.lines[key])) {
      say(`  ${shown(site.path)}:${site.line}  ${shown(site.part)}  ${shown(site.text.trim())}`);
    }
  }
  say("tie-count: take the new lines out, or move them into that cloud's own folder behind its shared wrapper");
  return EXIT.red;
}

function parse(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!/^--(?:root|head|base|remote|table|folders|repository)$/.test(key ?? '') || value === undefined) {
      throw new NotRead(`usage: count.mjs --root <checkout> --repository <owner/name> --base <ref or commit> [--head <commit>] [--remote <name>] [--table <file>] [--folders <file>]; read ${shown(key)}`);
    }
    options[key.slice(2)] = value;
  }
  return options;
}

function main() {
  try {
    const options = parse(process.argv.slice(2));
    const load = (file) => JSON.parse(readFileSync(file, 'utf8'));
    process.exitCode = judge({
      root: options.root ?? '.',
      head: options.head ?? 'HEAD',
      base: options.base ?? '',
      remote: options.remote ?? 'origin',
      token: process.env.TIE_COUNT_TOKEN ?? '',
      table: load(options.table || TABLE_PATH),
      folders: load(options.folders || FOLDERS_PATH),
      repository: options.repository ?? '',
    });
  } catch (error) {
    // Whatever stopped the reading, it was not taken: never 1, which would claim it was read red.
    console.log(`not read: ${shown(error instanceof Error ? error.message : String(error))}`);
    process.exitCode = EXIT.unread;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main();
