// The leak check (leak-check/action.yml, leak-check/scan.mjs): it reads every tracked file and the
// tip of every branch, tag and pull request ref the remote serves, matches the names its one-way
// hash list holds, refuses a finding in the files that leak-check/known.json does not accept, and
// records its counts as one notice titled "Leak check". Every name here is invented, the hash list
// is a fixture, and the refs come from a repository built in a temporary folder: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const FIXTURES = path.join(here, 'fixtures', 'leak-check');
const HASHES = path.join(FIXTURES, 'hashes.json');
// The fixture list is keyed with this invented key; the scanner reads it from LEAK_CHECK_KEY.
const KEY = 'invented-fixture-key-not-a-real-secret';
const NO_KEY = 'the public name list can be checked without the key';
const NOTES = path.join(FIXTURES, 'repo', 'notes.md');
const SCAN = path.join(ROOT, 'leak-check', 'scan.mjs');
const NOT_REFUSED = 'a new leak finding was not refused';
// The invented private names the fixture list holds, which no output may repeat.
const PLAIN = ['lantern-vault', 'quill', 'Odalys', 'Fenwick', 'marlo@'];

const load = async (file) => {
  try { return await import(path.join(ROOT, 'leak-check', file)); } catch (e) { return { missing: e.message }; }
};
const hashes = await load('hashes.mjs');
const scan = await load('scan.mjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leak-check-'));
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  LEAK_CHECK_KEY: KEY,
};
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, env: GIT_ENV, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
};
const commitAll = (cwd, message) => { git(cwd, 'add', '-A'); git(cwd, 'commit', '-q', '-m', message); return git(cwd, 'rev-parse', 'HEAD'); };

// A git repository holding these files ({ path: contents }), committed.
const repoOf = (files) => {
  const dir = tmp();
  git(dir, 'init', '-q');
  for (const [p, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), body); }
  commitAll(dir, 'files');
  return dir;
};
// A git repository holding the fixture notes as its one tracked file.
const notesRepo = () => repoOf({ 'notes.md': fs.readFileSync(NOTES) });
const run = (args) => {
  const r = spawnSync(process.execPath, [SCAN, ...args], { encoding: 'utf8', env: GIT_ENV });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const writeKnown = (dir, known) => { const f = path.join(dir, 'known.json'); fs.writeFileSync(f, JSON.stringify(known)); return f; };
// Scans dir with the fixture list, accepting `findings` for `repository`; `extra` arguments follow.
const scanRepo = (dir, { findings = [], repository = 'dazzer-io/example', extra = [] } = {}) =>
  run(['--hashes', HASHES, '--known', writeKnown(tmp(), { 'role-addresses': ROLES, findings }), '--repository', repository, '--root', dir, ...extra]);
// A one-commit clone of origin, scanned with the refs its origin serves.
const scanClone = (origin) => {
  const work = tmp();
  git(work, 'clone', '-q', '--depth=1', `file://${origin}`, 'copy');
  return scanRepo(path.join(work, 'copy'), { extra: ['--refs', 'origin'] });
};
const noticeOf = (out) => (out.match(/^::notice title=Leak check::(.*)$/m) ?? [])[1] ?? null;
const HEAD = /^files: (\d+) read, (\d+) new findings, (\d+) known; refs: not read\b/;
const NOTICE = /^files: (\d+) read, (\d+) new findings, (\d+) known; refs: (\d+) read, (\d+) findings on branches and tags, (\d+) on pull request refs/;
const assertNoPlain = (out) => {
  for (const p of PLAIN) assert.ok(!out.includes(p), `the run's output repeats the private name it found, which would publish it (${p}): ${out}`);
};

// What the fixture notes hold, by line: dazzer-io/quill (5), lantern-vault (6), Odalys Fenwick (7),
// marlo@brightfen.example (8). The bare quill (5), the role address (8) and the public repository (9) are not findings.
const EXPECTED = [
  { line: 5, kind: 'repositories' },
  { line: 6, kind: 'repositories' },
  { line: 7, kind: 'people' },
  { line: 8, kind: 'addresses' },
];
const ROLES = ['help@brightfen.example'];

test('the matcher finds each kind of private name by line, and passes an ordinary word, a role address and a public repository', () => {
  assert.equal(typeof scan.matcher, 'function', `${NOT_REFUSED}: leak-check/scan.mjs has no matcher (${scan.missing ?? 'not exported'})`);
  assert.equal(typeof hashes.loadList, 'function', `${NOT_REFUSED}: leak-check/hashes.mjs has no loadList (${hashes.missing ?? 'not exported'})`);
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  const found = match(fs.readFileSync(NOTES, 'utf8'), 'notes.md');
  assert.deepEqual(found.map((f) => ({ line: f.line, kind: f.kind })), EXPECTED, `${NOT_REFUSED}: the matcher found ${JSON.stringify(found)}`);
  for (const f of found) {
    assert.equal(f.path, 'notes.md', `a finding does not name its file: ${JSON.stringify(f)}`);
    assert.match(f.hash, /^[0-9a-f]{64}$/, `a finding does not carry the one-way hash it matched: ${JSON.stringify(f)}`);
  }
  assertNoPlain(JSON.stringify(found));
});

test('a name split over two lines, in capitals or as a possessive is still the person', () => {
  assert.equal(typeof scan.matcher, 'function', `${NOT_REFUSED}: leak-check/scan.mjs has no matcher (${scan.missing ?? 'not exported'})`);
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  const found = match('Thanks to ODALYS\nFENWICK, and to Odalys Fenwick\'s notes.\n', 'thanks.md');
  assert.deepEqual(found.map((f) => [f.line, f.kind]), [[1, 'people'], [2, 'people']],`${NOT_REFUSED}: the matcher found ${JSON.stringify(found)}`);
});

test('the list is keyed: a name matches only under the key, and a list read with no key or carrying a salt is refused saying "no key"', () => {
  assert.equal(typeof hashes.loadList, 'function', `${NO_KEY}: leak-check/hashes.mjs has no loadList (${hashes.missing ?? 'not exported'})`);
  const list = hashes.loadList(HASHES, KEY);
  assert.ok(list.repositories.has(hashes.oneWay('Lantern-Vault ', KEY)), `${NO_KEY}: a name hashed under the key was not found in its list`);
  assert.equal(hashes.loadHashes(HASHES, KEY).size, 4, 'loadHashes does not hold every hash of the keyed list');
  // A stranger holding the public list and a guess, but not the key, confirms nothing.
  const guess = (name) => [crypto.createHash('sha256').update(name).digest('hex'), hashes.oneWay(name, 'a-guessed-key-that-is-not-the-key')];
  for (const h of guess('lantern-vault')) assert.ok(!list.all.has(h), `${NO_KEY}: a guess hashed without the key matched the list`);
  assert.equal(hashes.oneWay('lantern-vault', KEY), crypto.createHmac('sha256', KEY).update('lantern-vault').digest('hex'), `${NO_KEY}: a name is not hashed as HMAC-SHA256 under the key`);
  for (const key of [undefined, '']) {
    assert.throws(() => hashes.loadList(HASHES, key), /^Error: no one-way hash list\b.*no key/, `${NO_KEY}: the list was read with ${JSON.stringify(key)} for a key`);
    assert.throws(() => hashes.oneWay('lantern-vault', key), /no key/, `${NO_KEY}: a name was hashed with ${JSON.stringify(key)} for a key`);
  }
  const dir = tmp();
  const salted = path.join(dir, 'salted.json');
  fs.writeFileSync(salted, JSON.stringify({ salt: 'an-invented-salt', repositories: ['a'.repeat(64)] }));
  assert.throws(() => hashes.loadList(salted, KEY), /^Error: no one-way hash list\b.*salt.*no key|^Error: no one-way hash list\b.*no key.*salt/, `${NO_KEY}: a list carrying a salt was read`);
});

test('the scanner run with no key stops red saying "no key", before reading anything', () => {
  const dir = repoOf({ 'a.md': 'nothing private\n' });
  for (const key of [undefined, '']) {
    const env = { ...GIT_ENV };
    if (key === undefined) delete env.LEAK_CHECK_KEY; else env.LEAK_CHECK_KEY = key;
    const r = spawnSync(process.execPath, [SCAN, '--hashes', HASHES, '--root', dir], { encoding: 'utf8', env });
    const out = `${r.stdout}${r.stderr}`;
    assert.notEqual(r.status, 0, `${NO_KEY}: the scanner passed with ${JSON.stringify(key)} for a key: ${out}`);
    assert.match(out, /no key/, `${NO_KEY}: the scanner stopped without saying "no key": ${out}`);
    assert.doesNotMatch(out, /files: \d+ read/, `the scanner read files with no key: ${out}`);
  }
  const r = spawnSync(process.execPath, [SCAN, '--hashes', HASHES, '--root', dir], { encoding: 'utf8', env: GIT_ENV });
  assert.ok(!`${r.stdout}${r.stderr}`.includes(KEY), `the scanner printed its key: ${r.stdout}${r.stderr}`);
});

test('the scan refuses a new finding in the tracked files, naming file, line and kind, never the name', () => {
  const r = scanRepo(notesRepo());
  assert.notEqual(r.status, 0, `${NOT_REFUSED}: the scan passed four findings in notes.md: ${r.out}`);
  for (const { line, kind } of EXPECTED) {
    const said = new RegExp(`^::error file=notes\\.md,line=${line},title=Leak finding::.*${kind === 'repositories' ? 'repository' : kind === 'people' ? 'person' : 'address'}`, 'm');
    assert.match(r.out, said, `${NOT_REFUSED}: no error names notes.md line ${line} (${kind}): ${r.out}`);
  }
  const notice = noticeOf(r.out);
  assert.match(notice ?? '', HEAD, `the run records no "Leak check" notice in its counted form: ${r.out}`);
  const [, files, fresh, knownCount] = notice.match(HEAD);
  assert.deepEqual([files, fresh, knownCount], ['1', '4', '0'], `${NOT_REFUSED}: the notice reads ${notice}`);
  assertNoPlain(r.out);
});

test('a finding known.json accepts is counted known and passes; the same name in another file is still new', () => {
  const dir = notesRepo();
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  const findings = match(fs.readFileSync(NOTES, 'utf8'), 'notes.md').map(({ path: p, kind, hash }) => ({ repository: 'dazzer-io/example', path: p, kind, hash }));
  const clean = scanRepo(dir, { findings });
  assert.equal(clean.status, 0, `four accepted findings were refused: ${clean.out}`);
  assert.match(noticeOf(clean.out) ?? '', /^files: 1 read, 0 new findings, 4 known;/, `the notice does not count four known findings: ${clean.out}`);
  // Another repository's acceptance does not carry over.
  const other = scanRepo(dir, { findings, repository: 'dazzer-io/elsewhere' });
  assert.notEqual(other.status, 0, `${NOT_REFUSED}: findings accepted for one repository passed in another: ${other.out}`);
  fs.writeFileSync(path.join(dir, 'more.md'), 'A second mention of lantern-vault.\n');
  commitAll(dir, 'more');
  const more = scanRepo(dir, { findings });
  assert.notEqual(more.status, 0, `${NOT_REFUSED}: a known name added to a new file passed: ${more.out}`);
  assert.match(more.out, /^::error file=more\.md,line=1,title=Leak finding::/m, `${NOT_REFUSED}: no error names more.md: ${more.out}`);
  assert.match(noticeOf(more.out) ?? '', /^files: 2 read, 1 new findings, 4 known;/, `the notice reads ${noticeOf(more.out)}`);
  assertNoPlain(more.out);
});

test('an untracked file is not read; a tracked binary holding no name is read as bytes and passes', () => {
  // An image's first bytes: a NUL, a stray 0xff, no name anywhere.
  const dir = repoOf({ 'notes.md': 'nothing private\n', 'logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0xff, 0x00]) });
  fs.writeFileSync(path.join(dir, 'scratch.md'), 'lantern-vault, not tracked\n');
  const r = scanRepo(dir);
  assert.equal(r.status, 0, `a clean tracked tree holding an image was refused: ${r.out}`);
  assert.match(noticeOf(r.out) ?? '', /^files: 2 read, 0 new findings, 0 known; refs: not read, no remote was named$/, `the notice does not count the image as read: ${r.out}`);
  assert.match(r.out, /^read as bytes: logo\.png /m, `the run does not name the file it read as bytes: ${r.out}`);
});

// A repository holding one tracked file of these bytes, scanned with no accepted findings.
const scanBytes = (name, bytes) => scanRepo(repoOf({ [name]: bytes }));
const utf16le = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const utf16be = (s) => Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(s, 'utf16le').swap16()]);
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');

test('a private name in a file that is not UTF-8 is still refused: UTF-16 with a byte-order mark, a stray Windows-1252 byte, a NUL', () => {
  const cases = [
    ['minutes.txt', utf16le('Minutes\r\nDrafted by Odalys Fenwick.\r\n'), 2, 'person', 'UTF-16 (little-endian) with a byte-order mark'],
    ['minutes-be.txt', utf16be('Minutes\nThe mirror is dazzer-io/quill.\n'), 2, 'repository', 'UTF-16 (big-endian) with a byte-order mark'],
    ['letter.md', Buffer.concat([Buffer.from('A note\nIt\'s lantern-vault'), Buffer.from([0x92]), Buffer.from('s backup.\n')]), 2, 'repository', 'UTF-8 with one stray 0x92 byte'],
    ['dump.bin', Buffer.concat([Buffer.from([0x00, 0x01, 0x02]), Buffer.from('\nwrite to marlo@brightfen.example\n'), Buffer.from([0x00])]), 2, 'address', 'a file holding a NUL byte'],
  ];
  for (const [name, bytes, line, said, what] of cases) {
    const r = scanBytes(name, bytes);
    assert.notEqual(r.status, 0, `${NOT_REFUSED}: a private name in ${what} passed the scan: ${r.out}`);
    const error = new RegExp(`^::error file=${escapeRegExp(name)},line=${line},title=Leak finding::.*${said}`, 'm');
    assert.match(r.out, error, `${NOT_REFUSED}: no error names ${name} line ${line} (${what}): ${r.out}`);
    assertNoPlain(r.out);
  }
});

// The runner takes a printed line as a workflow command when it starts with :: after leading white
// space (U+0085 among it) or holds ##[ anywhere, and undoes %25, %0D and %0A; data is the one escape.
test('a file name or path holding a line break, ::, U+0085 or ##[ cannot forge a workflow command in the log', () => {
  assert.equal(typeof scan.data, 'function', 'leak-check/scan.mjs exports no data, the one escape for printed text');
  assert.equal(scan.data('50%\r\n\u0085::a ##[b'), '50%25%0D%0A\u0085%3A%3Aa ##%5Bb', 'data does not escape %, CR, LF, :: and ##[');
  const dir = notesRepo();
  const odd = 'odd\n\u0085::warning title=forged::known.md ##[warning]forged';
  fs.writeFileSync(path.join(dir, odd), 'A mention of lantern-vault.\n');
  commitAll(dir, 'odd');
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  const findings = [
    ...match(fs.readFileSync(NOTES, 'utf8'), 'notes.md'),
    ...match('A mention of lantern-vault.\n', odd),
  ].map(({ path: p, kind, hash }) => ({ path: p, kind, hash }));
  const r = scanRepo(dir, { findings, extra: ['notes.md', odd, 'gone\n::error title=forged::gone.md'] });
  assert.ok(r.out.includes('known: odd%0A\u0085%3A%3Awarning title=forged%3A%3Aknown.md ##%5Bwarning]forged:1 '), `the known finding's path was not escaped: ${r.out}`);
  assert.match(r.out, /^could not read gone%0A%3A%3Aerror title=forged%3A%3Agone\.md: /m, `the unopened path was not escaped: ${r.out}`);
  const forged = r.out.split('\n').filter((l) => l.includes('##[') || /\r/.test(l) || (/^[\s\u0085]*::/.test(l) && !/^::(?:error|notice) [^:]*title=Leak (?:finding|check)::/.test(l)));
  assert.deepEqual(forged, [], `a file name forged a workflow command in the log: ${r.out}`);
});

test('a known-findings list that is not readable stops the scan red, naming the entry by place', () => {
  const dir = notesRepo();
  const work = tmp();
  for (const [name, body] of [['gone.json', null], ['broken.json', '{'], ['plain.json', JSON.stringify({ findings: [{ path: 'notes.md', kind: 'people', hash: 'Odalys Fenwick' }] })]]) {
    const f = path.join(work, name);
    if (body !== null) fs.writeFileSync(f, body);
    const r = run(['--hashes', HASHES, '--known', f, '--repository', 'dazzer-io/example', '--root', dir]);
    assert.notEqual(r.status, 0, `the scan ran on the unreadable ${name}: ${r.out}`);
    assert.match(r.out, /no known-findings list/, `the scan stopped on ${name} without saying "no known-findings list": ${r.out}`);
    assertNoPlain(r.out);
  }
  const r = run(['--hashes', HASHES, '--known', path.join(work, 'plain.json'), '--root', dir]);
  assert.match(r.out, /findings\[0\]/, `the refusal does not name the entry by place: ${r.out}`);
});

test('the tip of every branch, tag and pull request ref the remote serves is read; their findings are counted apart and do not refuse the change', () => {
  const origin = tmp();
  git(origin, 'init', '-q');
  fs.writeFileSync(path.join(origin, 'README.md'), 'A public readme.\n');
  const main = commitAll(origin, 'readme');
  git(origin, 'tag', '-a', 'v1', '-m', 'first');
  git(origin, 'checkout', '-q', '-b', 'parked');
  fs.writeFileSync(path.join(origin, 'parked.md'), 'Parked work for lantern-vault.\n');
  commitAll(origin, 'parked');
  git(origin, 'checkout', '-q', '-b', 'pull-3', 'main');
  fs.writeFileSync(path.join(origin, 'draft.md'), 'Drafted by Odalys Fenwick for dazzer-io/quill.\n');
  const pull = commitAll(origin, 'draft');
  git(origin, 'update-ref', 'refs/pull/3/head', pull);
  git(origin, 'checkout', '-q', 'main');
  git(origin, 'branch', '-q', '-D', 'pull-3');
  assert.equal(git(origin, 'rev-parse', 'HEAD'), main);
  const r = scanClone(origin);
  assert.equal(r.status, 0, `findings on branches and pull request refs refused a change whose files are clean: ${r.out}`);
  const notice = noticeOf(r.out);
  assert.match(notice ?? '', NOTICE, `the run records no "Leak check" notice in its counted form: ${r.out}`);
  const [, files, fresh, , refs, onBranches, onPulls] = notice.match(NOTICE);
  assert.deepEqual({ files, fresh, refs, onBranches, onPulls }, { files: '1', fresh: '0', refs: '4', onBranches: '1', onPulls: '2' },
    `the notice does not read main, parked, v1 and the pull request ref, with one finding on a branch and two on the pull request ref: ${notice}`);
  assert.match(r.out, /refs\/heads\/parked: parked\.md:1 /, `the run does not say where the finding on the branch is: ${r.out}`);
  assert.match(r.out, /refs\/pull\/3\/head: draft\.md:1 /, `the run does not say where the findings on the pull request ref are: ${r.out}`);
  assertNoPlain(r.out);
});

test('a remote that serves nothing is read as unknown refs, never as none', () => {
  const r = scanRepo(repoOf({ 'notes.md': 'nothing private\n' }), { extra: ['--refs', 'nowhere'] });
  assert.match(r.out, /could not read the refs of the remote --refs names/, `a remote that could not be listed was not said: ${r.out}`);
  assert.match(noticeOf(r.out) ?? '', /refs: unknown/, `a remote that could not be listed was counted as read: ${r.out}`);
});

test('the shipped known.json is hashes and places only', () => {
  const file = path.join(ROOT, 'leak-check', 'known.json');
  assert.ok(fs.existsSync(file), 'leak-check/known.json is not there');
  const known = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Array.isArray(known.findings), 'known.json holds no findings list');
  for (const [i, f] of known.findings.entries()) assert.match(f.hash ?? '', /^[0-9a-f]{64}$/, `known.json findings[${i}] holds no one-way hash`);
  assert.ok(Array.isArray(known['role-addresses']) && known['role-addresses'].every((a) => /^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(a)), 'known.json holds no role-address list');
});

test('the action reads the files and refs, pins every outside action by its full commit and puts no input into its script', () => {
  const file = path.join(ROOT, 'leak-check', 'action.yml');
  assert.ok(fs.existsSync(file), `${NOT_REFUSED}: leak-check/action.yml is not there`);
  const action = parse(fs.readFileSync(file, 'utf8'));
  assert.equal(action.runs?.using, 'composite', 'the leak check is not a composite action');
  const steps = action.runs.steps ?? [];
  for (const s of steps) {
    if (typeof s.uses === 'string') assert.match(s.uses, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/, `the action uses ${s.uses} without pinning it by its full commit`);
    if (typeof s.run === 'string') assert.doesNotMatch(s.run, /\$\{\{/, `a step's script reads an expression directly, not through its environment: ${s.run}`);
  }
  const scanStep = steps.find((s) => typeof s.run === 'string' && /scan\.mjs/.test(s.run));
  assert.ok(scanStep, `${NOT_REFUSED}: no step runs leak-check/scan.mjs`);
  for (const flag of ['--hashes', '--known', '--repository', '--refs']) assert.ok(scanStep.run.includes(flag), `the scan step does not pass ${flag}`);
});

// A pull request from a fork is handed no secret, so its key input is empty: the step stops red and
// says why, never reading the list as if it could.
test('the action takes a required key, hands it to the scan as LEAK_CHECK_KEY, and stops red saying why when it is empty', () => {
  const action = parse(fs.readFileSync(path.join(ROOT, 'leak-check', 'action.yml'), 'utf8'));
  assert.equal(action.inputs?.key?.required, true, `${NO_KEY}: the action takes no required key input: ${JSON.stringify(action.inputs?.key)}`);
  const scanStep = (action.runs?.steps ?? []).find((s) => typeof s.run === 'string' && /scan\.mjs/.test(s.run));
  assert.ok(scanStep, 'no step runs leak-check/scan.mjs');
  assert.equal(scanStep.env?.LEAK_CHECK_KEY, '${{ inputs.key }}', `${NO_KEY}: the scan step does not read the key input as LEAK_CHECK_KEY: ${JSON.stringify(scanStep.env)}`);
  const dir = repoOf({ 'a.md': 'nothing private\n' });
  const env = { ...GIT_ENV, LEAK_HASHES: HASHES, LEAK_KNOWN: '', LEAK_REMOTE: 'origin', LEAK_PATH: dir, LEAK_ACTION: path.join(ROOT, 'leak-check'), LEAK_REPOSITORY: 'dazzer-io/example', LEAK_OWNER: 'dazzer-io', GITHUB_WORKSPACE: dir };
  const empty = spawnSync('bash', ['-c', scanStep.run], { encoding: 'utf8', env: { ...env, LEAK_CHECK_KEY: '' } });
  const said = `${empty.stdout}${empty.stderr}`;
  assert.notEqual(empty.status, 0, `${NO_KEY}: the scan step passed with an empty key: ${said}`);
  assert.match(said, /^::error .*no key/m, `${NO_KEY}: the scan step stopped without an error saying "no key": ${said}`);
  assert.match(said, /fork/, `the scan step does not say a fork's pull request is handed no secret: ${said}`);
  const keyed = spawnSync('bash', ['-c', scanStep.run], { encoding: 'utf8', env });
  assert.equal(keyed.status, 0, `the scan step refused a clean checkout with the key: ${keyed.stdout}${keyed.stderr}`);
});

// ---------- names, ref names, hidden letters, hostnames ----------

test('a private name as a file or folder name is a finding, and the log hides that part of the path', () => {
  const clean = 'nothing private\n';
  const r = scanRepo(repoOf({ 'docs/lantern-vault/readme.md': clean, 'dazzer-io/quill/a.md': clean, 'Odalys Fenwick.txt': clean }));
  assert.notEqual(r.status, 0, `${NOT_REFUSED}: private names as file and folder names passed: ${r.out}`);
  const named = r.out.split('\n').filter((l) => /^::error .*title=Leak finding::.*file or folder name/.test(l));
  assert.equal(named.length, 3, `${NOT_REFUSED}: not one name finding for each of the three paths: ${r.out}`);
  assert.match(noticeOf(r.out) ?? '', /^files: 3 read, 3 new findings, 0 known;/, `the notice does not count the three name findings: ${r.out}`);
  assertNoPlain(r.out);
});

test('a private name in a ref name, or in a file name on a ref, is found on that ref', () => {
  const origin = tmp();
  git(origin, 'init', '-q');
  fs.writeFileSync(path.join(origin, 'README.md'), 'A public readme.\n');
  commitAll(origin, 'readme');
  git(origin, 'branch', 'feature/lantern-vault');
  git(origin, 'checkout', '-q', '-b', 'side');
  fs.writeFileSync(path.join(origin, 'Odalys-Fenwick.md'), 'nothing private\n');
  commitAll(origin, 'side');
  git(origin, 'checkout', '-q', 'main');
  const r = scanClone(origin);
  assert.equal(r.status, 0, `findings on refs refused a change whose files are clean: ${r.out}`);
  assert.match(r.out, /^refs\/heads\/feature\/\S+: ref name .*repository/m, `the ref name holding a private repository name is not a finding: ${r.out}`);
  assert.match(r.out, /^refs\/heads\/side: \S+ \(file or folder name\) .*person/m, `a private name as a file name on a ref is not a finding: ${r.out}`);
  const [, , , , , onBranches] = (noticeOf(r.out) ?? '').match(NOTICE) ?? [];
  assert.equal(onBranches, '2', `the notice does not count the two name findings on refs: ${noticeOf(r.out)}`);
  assertNoPlain(r.out);
});

test('a name split by format characters, or in fullwidth or decomposed letters, is still found', () => {
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  const cases = [
    ['lantern\u200d-vault', 'repositories', 'a zero-width joiner'],
    ['lan\u00adtern-vault', 'repositories', 'a soft hyphen'],
    ['dazzer-io/qu\u200bill', 'repositories', 'a zero-width space'],
    ['\uff4c\uff41\uff4e\uff54\uff45\uff52\uff4e\uff0d\uff56\uff41\uff55\uff4c\uff54', 'repositories', 'fullwidth letters'],
    ['Odalys Fenwic\u200ek', 'people', 'a left-to-right mark'],
  ];
  for (const [text, kind, what] of cases) {
    const found = match(`${text}\n`, 'x.md');
    assert.deepEqual(found.map((f) => f.kind), [kind], `${NOT_REFUSED}: a name written with ${what} was not found: ${JSON.stringify(found)}`);
  }
  const list = { key: KEY, repositories: new Set(), people: new Set([hashes.oneWay('ren\u00e9e caul', KEY)]), addresses: new Set() };
  const decomposed = scan.matcher(list)('Signed, Rene\u0301e Caul.\n', 'x.md');
  assert.equal(decomposed.length, 1, `${NOT_REFUSED}: a name in decomposed letters was not found: ${JSON.stringify(decomposed)}`);
});

test('a listed address domain is found as a hostname: in a URL, bare, and as a subdomain\'s parent', () => {
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  for (const text of ['See https://brightfen.example/docs for more.', 'Hosted at brightfen.example.', 'Mirror: http://cdn.eu.brightfen.example:8080/x', 'mail marlo@mail.brightfen.example']) {
    const found = match(`${text}\n`, 'x.md');
    assert.deepEqual(found.map((f) => f.kind), ['addresses'], `${NOT_REFUSED}: the listed domain was not found in "${text.replace(/brightfen/g, 'b…')}": ${JSON.stringify(found)}`);
  }
  for (const text of ['Ask help@brightfen.example.', 'A brightfenx.example site and notbrightfen.example.org.', 'file notes.md']) {
    assert.deepEqual(match(`${text}\n`, 'x.md'), [], `a role address or another host was found as the listed domain in "${text.replace(/brightfen/g, 'b…')}"`);
  }
});

test('without --refs the notice says the refs were not read, never "0 read"', () => {
  const r = run(['--hashes', HASHES, '--root', repoOf({ 'a.md': 'nothing private\n' })]);
  assert.equal(r.status, 0, `a clean run was refused: ${r.out}`);
  const notice = noticeOf(r.out) ?? '';
  assert.match(notice, /; refs: not read\b/, `the notice does not say the refs were not read: ${notice}`);
  assert.doesNotMatch(notice, /refs: 0 read/, `the notice reads refs it never read as "0 read": ${notice}`);
});

test('the README says what is read and what is not, and makes no claim the hash list keeps names secret', () => {
  const t = fs.readFileSync(path.join(ROOT, 'leak-check', 'README.md'), 'utf8').replace(/\s+/g, ' ').toLowerCase();
  for (const read of ['file contents', 'file and folder names', 'ref names', 'ref trees']) assert.ok(t.includes(read), `the README does not say it reads ${read}`);
  for (const not of ['commit messages', 'author names and emails', 'tag messages', 'pull request titles and bodies', 'git lfs content']) assert.ok(t.includes(not), `the README does not say it does not read ${not}`);
  assert.match(t, /cannot be checked without the key/, `${NO_KEY}: the README does not say the list cannot be checked without the key`);
  assert.match(t, /salted lists in (?:the )?history stay readable/, 'the README does not say the salted lists in history stay readable');
  assert.doesNotMatch(t, /hashing it with the salt/, `${NO_KEY}: the README still tells a reader to hash a guess with the salt`);
  assert.doesNotMatch(t, /what a stranger can read/, 'the README still claims it reads what a stranger can read');
  assert.doesNotMatch(t, /keeps? (?:the )?names? (?:secret|private)/i, 'the README claims the list keeps names secret');
  // A failed ref fetch prints git's last error line (through hide), so the README says so.
  assert.doesNotMatch(t, /no message repeats[^.]*git's own error text/, 'the README claims no message repeats git\'s error text, but a failed ref fetch prints its last line');
  assert.match(t, /last line of git's error, and that line passes through the same hiding/, 'the README does not say a failed ref fetch prints git\'s last error line through the hiding');
});

test('a name a zero-width space or word joiner separates is found split as well as joined', () => {
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  for (const [mark, what] of [['\u200b', 'a zero-width space'], ['\u2060', 'a word joiner']]) {
    const found = match(`Drafted by Odalys${mark}Fenwick.\n`, 'x.md');
    assert.deepEqual(found.map((f) => f.kind), ['people'], `${NOT_REFUSED}: a person's name separated by ${what} was not found: ${JSON.stringify(found)}`);
    assert.deepEqual(match.names(`docs/Odalys${mark}Fenwick.md`).map((f) => f.kind), ['people'], `${NOT_REFUSED}: a file name separated by ${what} was not found`);
    assert.equal(match.hide(`docs/Odalys${mark}Fenwick.md`), 'docs/[hidden]', `a file name separated by ${what} is not hidden in the log`);
  }
  assert.equal(hashes.oneWay('lantern-vault', KEY), '171e99e77cd2dc9c149f4b1a822683c76b0804d9b63cc49c1c238f1e545c2607', 'the one-way hash of an ASCII name changed');
});

test('a failed fetch\'s reason is printed with a private name in it hidden', () => {
  const match = scan.matcher(hashes.loadList(HASHES, KEY), { roles: ROLES });
  const refs = [{ ref: 'refs/heads/main', state: 'unknown', findings: null, why: 'couldn\'t find remote ref refs/heads/lantern-vault', named: [] }];
  const said = scan.verdict({ files: { read: [{ path: 'a.md', texts: [''] }], unread: [] }, fresh: [], known: [], refs, hide: match.hide }).lines.join('\n');
  assert.match(said, /^could not read refs\/heads\/main: /m, `the run does not name the ref it could not read: ${said}`);
  assertNoPlain(said);
});

test('a known.json entry with "in": "name" accepts a name finding, and a plain entry does not', () => {
  const p = 'docs/lantern-vault/readme.md';
  const dir = repoOf({ [p]: 'nothing private\n' });
  const hash = hashes.oneWay('lantern-vault', KEY);
  const accepted = scanRepo(dir, { findings: [{ path: p, kind: 'repositories', hash, in: 'name' }] });
  assert.equal(accepted.status, 0, `an entry with "in": "name" did not accept the name finding: ${accepted.out}`);
  assert.match(noticeOf(accepted.out) ?? '', /^files: 1 read, 0 new findings, 1 known;/, `the notice does not count the accepted name finding: ${accepted.out}`);
  const plain = scanRepo(dir, { findings: [{ path: p, kind: 'repositories', hash }] });
  assert.notEqual(plain.status, 0, `${NOT_REFUSED}: a plain entry, meant for file contents, accepted a name finding: ${plain.out}`);
  assertNoPlain(`${accepted.out}${plain.out}`);
});

// ---------- personal data and history ----------

// Invented personal data, built in pieces so this file holds none the detectors would find.
const MEMBER = ['owner', 'member', 'id'].join('_');
const WORK_LIST = `${JSON.stringify({ tasks: [{ [MEMBER]: 4127, assignee: 'Mira Quell', title: 'An invented task' }] }, null, 1)}\n`;
const INVENTED = ['4127', 'Mira', 'Quell'];
const assertNoInvented = (out) => {
  for (const p of INVENTED) assert.ok(!out.includes(p), `the run's output repeats what it found (${p}): ${out}`);
};
// A keyed list holding the invented person alone, under the fixture key.
const personList = () => {
  const f = path.join(tmp(), 'list.json');
  fs.writeFileSync(f, JSON.stringify({ keyCheck: hashes.keyCheck(KEY), people: [hashes.oneWay('Mira Quell', KEY)] }));
  return f;
};
const scanHistory = (dir, known = { 'role-addresses': [], findings: [] }) =>
  run(['--hashes', personList(), '--known', writeKnown(tmp(), known), '--repository', 'example-org/demo', '--owner', 'example-org', '--root', dir, '--history']);

test('personal() finds a member-id field, an email address and a phone number by line, and passes reserved and role addresses', () => {
  assert.equal(typeof scan.personal, 'function', `${NOT_REFUSED}: leak-check/scan.mjs has no personal (${scan.missing ?? 'not exported'})`);
  const role = ['help', 'lanternfold.io'].join('@');
  const known = { roles: [role], findings: [] };
  const fields = [`"${MEMBER}": 4127`, `${MEMBER}: 4127`, `${'ownerMember'}Id = 4127;`, `WHERE ${'member'}_id = 4127`];
  for (const f of fields) assert.deepEqual(scan.personal(`x\n${f}\n`, 'a.txt', { known }).map((h) => [h.line, h.kind]), [[2, 'member-ids']], `${NOT_REFUSED}: the member-id field ${f.replace('4127', 'N')} was not found`);
  const mail = ['mira', 'lanternfold.io'].join('@');
  assert.deepEqual(scan.personal(`Write to ${mail}.\n`, 'a.md', { known }).map((h) => h.kind), ['emails'], `${NOT_REFUSED}: an email address was not found`);
  const phone = ['+44', '20', '7946', '0958'].join(' ');
  assert.deepEqual(scan.personal(`Call ${phone}.\n`, 'a.md', { known }).map((h) => h.kind), ['phones'], `${NOT_REFUSED}: a phone number was not found`);
  for (const ok of ['maker@example.com', 'a@b.example.org', 'x@host.invalid', 'y@z.test', '12345+maker@users.noreply.github.com', role, 'version 1.2.3 at +0000', 'sha512-ab+12345678901cd==']) {
    assert.deepEqual(scan.personal(`${ok}\n`, 'a.md', { known }), [], `a reserved, role or ordinary text was found as personal data: ${ok.replace(/\d/g, 'N')}`);
  }
  const accepted = scan.personal(`Write to ${mail}.\n`, 'a.md', { known: { roles: [], findings: [{ path: 'a.md', kind: 'emails' }] } });
  assert.deepEqual(accepted, [], 'a finding known.json accepts by path and kind was not passed');
  const scoped = { roles: [], findings: [{ repository: 'example-org/alpha', path: 'a.md', kind: 'emails' }] };
  assert.deepEqual(scan.personal(`Write to ${mail}.\n`, 'a.md', { known: scoped, repository: 'example-org/alpha' }), [], 'a finding known.json accepts for this repository was not passed');
  assert.deepEqual(scan.personal(`Write to ${mail}.\n`, 'a.md', { known: scoped, repository: 'example-org/beta' }).map((h) => h.kind), ['emails'], `${NOT_REFUSED}: an entry for another repository accepted the same path`);
  assertNoInvented(JSON.stringify(scan.personal(WORK_LIST, 'w.json', { known })));
});

test('the history is read blob by blob: a work list and an enrolled name at HEAD, after their removal, added only in a merge, and in UTF-16, never printed', () => {
  const dir = repoOf({ 'README.md': 'A public readme.\n', 'data/work.json': WORK_LIST, 'notes.md': 'Thanks, maker@example.com.\n' });
  const atHead = scanHistory(dir);
  assert.notEqual(atHead.status, 0, `${NOT_REFUSED}: a work list with member ids at HEAD passed: ${atHead.out}`);
  assert.match(atHead.out, /history: commit [0-9a-f]{40}, data\/work\.json:\d+: a member-id field/, `${NOT_REFUSED}: the member-id field at HEAD is not named by commit and path: ${atHead.out}`);
  assert.match(atHead.out, /history: commit [0-9a-f]{40}, data\/work\.json:\d+: a private person's name/, `${NOT_REFUSED}: the enrolled name at HEAD is not found in history: ${atHead.out}`);
  assert.doesNotMatch(atHead.out, /notes\.md/, `an address at a reserved domain was found: ${atHead.out}`);
  git(dir, 'rm', '-r', '-q', 'data');
  commitAll(dir, 'remove');
  const removed = scanHistory(dir);
  assert.notEqual(removed.status, 0, `${NOT_REFUSED}: a work list removed from HEAD passed, though its history ships with every clone: ${removed.out}`);
  // Added only in a merge's resolution, then removed: git log -p never shows it.
  git(dir, 'checkout', '-q', '-b', 'side');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'side');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--no-ff', '--no-commit', 'side');
  fs.writeFileSync(path.join(dir, 'later.json'), WORK_LIST.replace('An invented task', 'Another invented task'));
  fs.writeFileSync(path.join(dir, 'notes.bin'), Buffer.from('Mira Quell\n', 'utf16le'));
  const merge = commitAll(dir, 'merge');
  git(dir, 'rm', '-q', 'later.json', 'notes.bin');
  commitAll(dir, 'two');
  const r = scanHistory(dir);
  assert.equal(r.status, 1, `${NOT_REFUSED}: data added only in a merge passed: ${r.out}`);
  assert.match(r.out, new RegExp(`history: commit ${merge}, later\\.json:\\d+: a member-id field`), `${NOT_REFUSED}: the merge-only work list is not named by the merge: ${r.out}`);
  assert.match(r.out, new RegExp(`history: commit ${merge}, notes\\.bin:1: a private person's name`), `${NOT_REFUSED}: the name in a UTF-16 file is not found: ${r.out}`);
  assert.match(noticeOf(r.out) ?? '', /; history: \d+ blobs read, \d+ new findings, 0 known$/, `the notice does not count the history: ${r.out}`);
  assertNoInvented(`${atHead.out}${removed.out}${r.out}`);
});

test('known.json accepts a history finding by commit and path alone', () => {
  const dir = repoOf({ 'README.md': 'A public readme.\n', 'data/work.json': WORK_LIST });
  const commit = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'rm', '-r', '-q', 'data');
  commitAll(dir, 'remove');
  const r = scanHistory(dir, { findings: [{ commit: commit.slice(0, 12), path: 'data/work.json' }] });
  assert.equal(r.status, 0, `a history finding accepted by commit and path was refused: ${r.out}`);
  assert.match(r.out, /^known in history: commit [0-9a-f]{40}, data\/work\.json:\d+ /m, `the accepted history finding is not listed as known: ${r.out}`);
  const other = scanHistory(dir, { findings: [{ commit: commit.slice(0, 12), path: 'elsewhere.json' }] });
  assert.equal(other.status, 1, `${NOT_REFUSED}: an entry for another path accepted the finding: ${other.out}`);
  assertNoInvented(`${r.out}${other.out}`);
});

test('known.json accepts a history finding in a folder named after a private name by its printed path, which never repeats the name', () => {
  const folder = ['mira', 'quell'].join('-');
  const dir = repoOf({ 'README.md': 'A public readme.\n', [`${folder}/work.json`]: WORK_LIST });
  const commit = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'rm', '-r', '-q', folder);
  commitAll(dir, 'remove');
  const r = scanHistory(dir, { findings: [{ commit: commit.slice(0, 12), path: '[hidden]/work.json' }] });
  assert.equal(r.status, 0, `a history finding accepted by its printed path was refused: ${r.out}`);
  assert.match(r.out, /^known in history: commit [0-9a-f]{40}, \[hidden\]\/work\.json:\d+ /m, `the accepted history finding is not listed as known: ${r.out}`);
  const other = scanHistory(dir, { findings: [{ commit: commit.slice(0, 12), path: '[hidden]/other.json' }] });
  assert.equal(other.status, 1, `${NOT_REFUSED}: a printed path for another file accepted the finding: ${other.out}`);
  const plain = scanHistory(dir, { findings: [{ commit: commit.slice(0, 12), path: 'elsewhere/[hidden].json' }] });
  assert.equal(plain.status, 1, `${NOT_REFUSED}: a hidden path that does not match accepted the finding: ${plain.out}`);
  assertNoInvented(`${r.out}${other.out}${plain.out}`);
});

test('a shallow clone refuses the history reading, naming fetch-depth 0', () => {
  const origin = repoOf({ 'a.md': 'one\n' });
  fs.writeFileSync(path.join(origin, 'a.md'), 'two\n');
  commitAll(origin, 'two');
  const work = tmp();
  git(work, 'clone', '-q', '--depth=1', `file://${origin}`, 'copy');
  const r = scanHistory(path.join(work, 'copy'));
  assert.equal(r.status, 1, `${NOT_REFUSED}: a shallow clone's history was read as clean: ${r.out}`);
  assert.match(r.out, /^::error title=Leak check::could not read the history: .*fetch-depth: 0/m, `the refusal does not name fetch-depth 0: ${r.out}`);
  assert.match(noticeOf(r.out) ?? '', /history: unknown/, `a cut history was counted as read: ${r.out}`);
});

test('fetching the served refs leaves a complete checkout complete; history is read from HEAD, branches and tags, never a pull request ref or a local-only branch', () => {
  const origin = repoOf({ 'README.md': 'A public readme.\n' });
  git(origin, 'checkout', '-q', '-b', 'pull-5');
  fs.writeFileSync(path.join(origin, 'served.json'), WORK_LIST);
  const pull = commitAll(origin, 'served only on a pull request ref');
  git(origin, 'checkout', '-q', 'main');
  git(origin, 'update-ref', 'refs/pull/5/head', pull);
  git(origin, 'branch', '-q', '-D', 'pull-5');
  const work = tmp();
  git(work, 'clone', '-q', '--no-local', origin, 'full');
  const full = path.join(work, 'full');
  git(full, 'checkout', '-q', '-b', 'mine');
  fs.writeFileSync(path.join(full, 'mine.json'), WORK_LIST);
  commitAll(full, 'local only');
  git(full, 'checkout', '-q', 'main');
  const scanFull = () => run(['--hashes', personList(), '--known', writeKnown(tmp(), { 'role-addresses': [], findings: [] }), '--repository', 'example-org/demo', '--owner', 'example-org', '--root', full, '--refs', 'origin', '--history']);
  const r = scanFull();
  assert.equal(git(full, 'rev-parse', '--is-shallow-repository'), 'false', `fetching the served refs made a complete checkout shallow, so the history read after it is refused: ${r.out}`);
  assert.doesNotMatch(r.out, /could not read the history/, `a complete checkout's history was refused after its served refs were fetched: ${r.out}`);
  // A stranger's pull request is no change of this repository and its owner cannot remove it, so
  // what it holds is a ref finding, listed and counted, never a history finding that fails the run.
  assert.equal(r.status, 0, `a finding only on a pull request ref failed the run, though neither a change nor the owner can remove it: ${r.out}`);
  assert.match(r.out, /refs\/pull\/5\/head: served\.json:\d+ a private person's name/, `the finding on the pull request ref is not listed as a ref finding: ${r.out}`);
  assert.doesNotMatch(r.out, /history: commit [0-9a-f]{40}, served\.json/, `a blob served only on a pull request ref was read as history: ${r.out}`);
  assert.doesNotMatch(r.out, /mine\.json/, `a local-only branch, never served, was read as history: ${r.out}`);
  // The same commit served on a branch is the owner's own history, so it fails.
  git(origin, 'update-ref', 'refs/heads/parked', pull);
  const onBranch = scanFull();
  assert.equal(onBranch.status, 1, `${NOT_REFUSED}: the same finding on a served branch passed: ${onBranch.out}`);
  assert.match(onBranch.out, /history: commit [0-9a-f]{40}, served\.json:\d+: a member-id field/, `${NOT_REFUSED}: the history read missed the branch the remote serves: ${onBranch.out}`);
  git(work, 'clone', '-q', '--depth=1', `file://${origin}`, 'shallow');
  const served = scan.remoteRefs(path.join(work, 'shallow'), 'origin');
  assert.ok(served.refs.includes('refs/pull/5/head'), `a shallow checkout no longer lists the pull request ref its remote serves: ${served.refs}`);
  assert.ok(served.serve('refs/pull/5/head').some((f) => f.path === 'served.json'), 'a shallow checkout no longer fetches the pull request ref its remote serves');
  assertNoInvented(`${r.out}${onBranch.out}`);
});

test('the action reads history unless told not to, and the README states the limit', () => {
  const action = parse(fs.readFileSync(path.join(ROOT, 'leak-check', 'action.yml'), 'utf8'));
  assert.equal(String(action.inputs?.history?.default), 'true', `the action does not read history by default: ${JSON.stringify(action.inputs?.history)}`);
  const step = (action.runs?.steps ?? []).find((s) => typeof s.run === 'string' && /scan\.mjs/.test(s.run));
  assert.equal(step.env?.LEAK_HISTORY, '${{ inputs.history }}', 'the scan step does not read the history input');
  const dir = repoOf({ 'data/work.json': WORK_LIST });
  const env = { ...GIT_ENV, LEAK_HASHES: HASHES, LEAK_KNOWN: '', LEAK_REMOTE: 'nowhere', LEAK_PATH: dir, LEAK_ACTION: path.join(ROOT, 'leak-check'), LEAK_REPOSITORY: 'dazzer-io/example', LEAK_OWNER: 'dazzer-io', GITHUB_WORKSPACE: dir };
  const on = spawnSync('bash', ['-c', step.run], { encoding: 'utf8', env: { ...env, LEAK_HISTORY: 'true' } });
  assert.notEqual(on.status, 0, `${NOT_REFUSED}: the step with history on passed a work list: ${on.stdout}${on.stderr}`);
  assert.match(on.stdout, /history: commit/, `the step with history on did not read history: ${on.stdout}`);
  const off = spawnSync('bash', ['-c', step.run], { encoding: 'utf8', env: { ...env, LEAK_HISTORY: 'false' } });
  assert.doesNotMatch(off.stdout, /history:/, `the step with history false still read history: ${off.stdout}`);
  const t = fs.readFileSync(path.join(ROOT, 'leak-check', 'README.md'), 'utf8').replace(/\s+/g, ' ').toLowerCase();
  for (const said of ['every blob', 'fetch-depth: 0', 'only when it is on the organisation\'s keyed people list', 'read at its head alone', 'member-id field']) assert.ok(t.includes(said), `the README does not say ${said}`);
});
