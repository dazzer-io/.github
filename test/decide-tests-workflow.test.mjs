// The decide-tests workflow runs the check the repository ruleset requires.
// The repository ruleset requires the status check context "decide-tests"
// (integration 15368, GitHub Actions) for this repository; a test here cannot
// read the ruleset, so the name is pinned below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';

const REQUIRED_CHECK = 'decide-tests'; // the repository ruleset's required_status_checks
const file = fileURLToPath(new URL('../.github/workflows/decide-tests.yml', import.meta.url));
const MISSING = 'no workflow runs the decide-tests check';
const NO_LEAK = 'decide-tests does not run the leak check';
// An action of this repository, called by its folder, runs the code of the change itself.
const LOCAL = /^\.\/[A-Za-z0-9_./-]+$/;

function read() {
  assert.ok(fs.existsSync(file), `${MISSING}: .github/workflows/decide-tests.yml is absent`);
  return fs.readFileSync(file, 'utf8');
}

// Each job with the name its check run takes: its name:, else its id.
const jobs = (wf) => Object.entries(wf.jobs ?? {}).map(([id, job]) => ({ ...job, check: job.name ?? id }));

test('a job of the workflow reports the check the ruleset requires', () => {
  const names = jobs(parse(read())).map((j) => j.check);
  assert.ok(names.includes(REQUIRED_CHECK),
    `${MISSING}: the jobs report ${JSON.stringify(names)}`);
});

test('it runs on pull requests and the merge queue', () => {
  const on = Object.keys(parse(read()).on ?? {});
  assert.ok(on.includes('pull_request'), `${MISSING} on pull requests`);
  assert.ok(on.includes('merge_group'), `${MISSING} in the merge queue`);
});

test('it holds a read-only token, keeps no credentials and names one secret, the leak check\'s key, twice', () => {
  const t = read();
  assert.deepEqual(parse(t).permissions, {}, 'the workflow\'s top grants a token');
  for (const j of jobs(parse(t))) assert.deepEqual(j.permissions, { contents: 'read' }, `the job ${j.check} grants other than contents: read`);
  const checkouts = jobs(parse(t)).flatMap((j) => j.steps ?? []).filter((s) => s.uses?.startsWith('actions/checkout@'));
  assert.ok(checkouts.length && checkouts.every((s) => s.with?.['persist-credentials'] === false), 'the checkout keeps its credentials');
  const secrets = [...t.matchAll(/secrets\.[A-Za-z0-9_]+/g)].map((m) => m[0]);
  // Once for the leak check step and once for the internal-names step, and nowhere else.
  assert.deepEqual(secrets, ['secrets.LEAK_CHECK_KEY', 'secrets.LEAK_CHECK_KEY'], `the workflow reads a secret other than the leak check's key, or names it other than twice: ${JSON.stringify(secrets)}`);
});

test('every action is pinned by commit and the tests run as test/*.test.mjs', () => {
  for (const u of jobs(parse(read())).flatMap((j) => [j.uses, ...(j.steps ?? []).map((s) => s.uses)]).filter(Boolean)) if (!LOCAL.test(u)) assert.match(u, /@[0-9a-f]{40}$/, `the action ${u} is not pinned by commit`);
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  assert.ok(job.steps?.some((s) => s.uses?.startsWith('actions/setup-node@')), 'the workflow sets up no Node');
  // Node 22 reads a bare folder (node --test test/) as one file and fails; the glob is
  // expanded by the shell, so every test file runs on any Node version.
  assert.ok(job.steps?.some((s) => s.run?.trim() === 'node --test test/*.test.mjs'),
    'the decide-tests check cannot run the tests: the job does not run node --test test/*.test.mjs');
});

// The required check refuses a leak: the leak check runs inside the decide-tests job, after a
// checkout that brings every branch and tag and before the tests, reading the list beside the
// action (no hashes input), so a change adding a private name never reaches a green check.
test('the decide-tests check runs the leak check over every ref before the tests', () => {
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  const steps = job.steps ?? [];
  const leak = steps.findIndex((s) => s.uses === './leak-check');
  const tests = steps.findIndex((s) => s.run?.trim() === 'node --test test/*.test.mjs');
  const checkout = steps.findIndex((s) => s.uses?.startsWith('actions/checkout@'));
  assert.ok(leak !== -1, `${NO_LEAK}: no step uses ./leak-check; the steps use ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.ok(tests === -1 || leak < tests, `${NO_LEAK} before the tests: it is step ${leak + 1}, the tests step ${tests + 1}`);
  assert.ok(checkout !== -1 && checkout < leak, `${NO_LEAK} over a checkout: the checkout is step ${checkout + 1}, the leak check step ${leak + 1}`);
  assert.equal(String(steps[checkout].with?.['fetch-depth']), '0', `${NO_LEAK} over every ref: the checkout fetches ${JSON.stringify(steps[checkout].with?.['fetch-depth'] ?? 1)} commit(s) deep, not every ref (fetch-depth: 0)`);
  assert.ok(!steps[leak].with?.hashes, `${NO_LEAK} against its own list: the step reads ${steps[leak].with?.hashes} instead of leak-check/hashes.json`);
  assert.ok(steps[leak].if === undefined && steps[leak]['continue-on-error'] === undefined, `${NO_LEAK} as a refusal: the step carries ${JSON.stringify({ if: steps[leak].if, 'continue-on-error': steps[leak]['continue-on-error'] })}`);
  // The list is keyed, so the step is handed the organisation's key; a fork's pull request gets none and reads red.
  assert.equal(steps[leak].with?.key, '${{ secrets.LEAK_CHECK_KEY }}', `the public name list can be checked without the key: the leak check step is not handed secrets.LEAK_CHECK_KEY, it reads ${JSON.stringify(steps[leak].with ?? {})}`);
});

// The required check lints the workflows itself: scripts/actionlint.mjs runs over every workflow
// (no file named) before the tests.
test('the decide-tests check lints every workflow with actionlint before the tests', () => {
  const NO_LINT = 'decide-tests does not lint the workflows with scripts/actionlint.mjs';
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  const steps = job.steps ?? [];
  const lint = steps.findIndex((s) => s.run?.trim() === 'node scripts/actionlint.mjs');
  const tests = steps.findIndex((s) => s.run?.trim() === 'node --test test/*.test.mjs');
  const node = steps.findIndex((s) => s.uses?.startsWith('actions/setup-node@'));
  assert.ok(lint !== -1, `${NO_LINT}: no step runs node scripts/actionlint.mjs; the steps run ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.ok(tests !== -1 && lint < tests, `${NO_LINT} before the tests: it is step ${lint + 1}, the tests step ${tests + 1}`);
  assert.ok(node !== -1 && node < lint, `${NO_LINT} after Node is set up: Node is step ${node + 1}, the lint step ${lint + 1}`);
  assert.ok(steps[lint].if === undefined && steps[lint]['continue-on-error'] === undefined, `${NO_LINT} as a refusal: the step carries ${JSON.stringify({ if: steps[lint].if, 'continue-on-error': steps[lint]['continue-on-error'] })}`);
});

// The workflow and its lint script are public: their comments explain the check to a reader and
// name none of the organisation's internal machinery, and no tracked file names it in plain text.
// scripts/internal-names.mjs reads for those names, held in scripts/internal-names.json keyed as the
// leak check's names are, under the organisation secret LEAK_CHECK_KEY, so nobody without the key
// can confirm a guessed phrase from the list. The decide-tests check runs it before the tests,
// handed the key; here it runs on an invented list under an invented key, over invented files.
const NO_KEY = 'the internal phrase list can be checked without the key';
const NAMES = 'decide-tests does not read for internal names with scripts/internal-names.mjs';
const SCRIPT = fileURLToPath(new URL('../scripts/internal-names.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixtures/internal-names/names.json', import.meta.url));
// The invented key the fixture list was made under; no real key is ever written here.
const KEY = 'invented-phrase-key-not-a-real-secret';

test('the decide-tests check reads for internal names before the tests, handed the key', () => {
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  const steps = job.steps ?? [];
  const names = steps.findIndex((s) => s.run?.trim() === 'node scripts/internal-names.mjs');
  const leak = steps.findIndex((s) => s.uses === './leak-check');
  const node = steps.findIndex((s) => s.uses?.startsWith('actions/setup-node@'));
  const tests = steps.findIndex((s) => s.run?.trim() === 'node --test test/*.test.mjs');
  assert.ok(names !== -1, `${NAMES}: no step runs node scripts/internal-names.mjs; the steps run ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.ok(leak !== -1 && leak < names && node < names, `${NAMES} after the leak check and Node: the leak check is step ${leak + 1}, Node step ${node + 1}, the read step ${names + 1}`);
  assert.ok(tests !== -1 && names < tests, `${NAMES} before the tests: it is step ${names + 1}, the tests step ${tests + 1}`);
  assert.ok(steps[names].if === undefined && steps[names]['continue-on-error'] === undefined, `${NAMES} as a refusal: the step carries ${JSON.stringify({ if: steps[names].if, 'continue-on-error': steps[names]['continue-on-error'] })}`);
  assert.equal(steps[names].env?.LEAK_CHECK_KEY, '${{ secrets.LEAK_CHECK_KEY }}', `${NO_KEY}: the internal-names step is not handed secrets.LEAK_CHECK_KEY, its env reads ${JSON.stringify(steps[names].env ?? {})}`);
});

// A folder git tracks, holding the two files whose comments are read and any other files given.
function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'internal-names-'));
  const all = { '.github/workflows/decide-tests.yml': '# Runs the tests.\nname: t\n', 'scripts/actionlint.mjs': '// Lints the workflows.\n', ...files };
  for (const [f, t] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), t);
  }
  spawnSync('git', ['init', '-q'], { cwd: root });
  spawnSync('git', ['add', '.'], { cwd: root });
  return root;
}
const run = (root, { list = FIXTURE, key = KEY } = {}) => {
  assert.ok(fs.existsSync(SCRIPT), `${NO_KEY}: scripts/internal-names.mjs is absent`);
  const env = { ...process.env, LEAK_CHECK_KEY: key };
  const r = spawnSync(process.execPath, [SCRIPT, '--list', list, '--root', root], { encoding: 'utf8', env });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
// A copy of the fixture list, changed by `change`.
const listWith = (change) => {
  const list = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  change(list);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'internal-names-list-')), 'names.json');
  fs.writeFileSync(file, JSON.stringify(list));
  return file;
};

test('the internal-names read passes ordinary words, and a prefix or workflow name outside the comments', () => {
  const r = run(repo({
    'notes.md': 'a quiet lamp and zedx, a quietly lit lantern, brass and a kettle\n',
    '.github/workflows/decide-tests.yml': '# Runs the tests.\nname: t\nenv:\n  ZED_RUNNER_2: lantern-sync.yml\n',
  }));
  assert.equal(r.status, 0, `${NO_KEY}: an ordinary repository was refused: ${r.out}`);
  assert.match(r.out, /no internal name found/, `the read did not say what it read: ${r.out}`);
});

test('the internal-names read finds a phrase split across two comment lines, a plural, hyphenated or underscored form, a workflow name and a setting prefix, naming each by file and hash', () => {
  const forms = ['two quiet lanterns', 'a quiet-lantern', 'QUIET_LANTERN', 'the quiet-lanterns', 'Brass Kettles'];
  const r = run(repo({
    ...Object.fromEntries(forms.map((t, i) => [`notes-${i}.md`, `${t}\n`])),
    '.github/workflows/decide-tests.yml': '# Reads a quiet\n# lantern here, and see lantern-sync.yml.\nname: t\n',
    'scripts/actionlint.mjs': '// reads ZED_RUNNER_2 and no bare ZED_ setting\n',
  }));
  assert.equal(r.status, 1, `${NO_KEY}: a planted name was not refused: ${r.out}`);
  for (let i = 0; i < forms.length; i += 1) assert.match(r.out, new RegExp(`notes-${i}\\.md: a machinery phrase \\(hash [0-9a-f]{64}\\)`), `${NO_KEY}: the planted form "${forms[i]}" was not found: ${r.out}`);
  const hashes = (f) => [...r.out.matchAll(new RegExp(`${f.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}: an internal name in its comments \\(hash ([0-9a-f]+)\\)`, 'g'))].map((m) => m[1]);
  const list = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const workflow = hashes('.github/workflows/decide-tests.yml');
  assert.ok(workflow.some((h) => list.machinery.includes(h)), `${NO_KEY}: a phrase split across two comment lines was not found: ${r.out}`);
  assert.ok(workflow.some((h) => list.workflowFiles.includes(h)), `${NO_KEY}: a workflow file name in a comment was not found: ${r.out}`);
  assert.deepEqual(hashes('scripts/actionlint.mjs'), list.prefixes, `${NO_KEY}: a setting prefix in a comment was not found: ${r.out}`);
  assert.doesNotMatch(r.out, /quiet|lantern|kettle|zed_/i, `the read repeated a phrase it found: ${r.out}`);
});

test('the internal-names read refuses an unkeyed list, an empty key and a wrong key', () => {
  const root = repo({ 'notes.md': 'nothing here\n' });
  for (const [what, list, want] of [
    ['a list with no keyCheck', listWith((l) => { delete l.keyCheck; }), /keyCheck/],
    ['a list carrying a salt', listWith((l) => { l.salt = 'pepper'; }), /salt/],
    ['a list carrying another field', listWith((l) => { l.people = []; }), /field "people"/],
    ['an entry that is not a hash', listWith((l) => { l.machinery[0] = 'quiet lantern'; }), /machinery\[0\] is not a 64-character hex hash/],
    ['an empty list', listWith((l) => { l.prefixes = []; }), /prefixes is not a list holding a hash/],
  ]) {
    const r = run(root, { list });
    assert.equal(r.status, 1, `${NO_KEY}: ${what} was read: ${r.out}`);
    assert.match(r.out, want, `${NO_KEY}: ${what} was refused without saying why: ${r.out}`);
  }
  const empty = run(root, { key: '' });
  assert.ok(empty.status === 1 && /no key/.test(empty.out), `${NO_KEY}: the list was read with an empty key: ${empty.out}`);
  const wrong = run(root, { key: 'a-guessed-key-that-is-not-the-key' });
  assert.ok(wrong.status === 1 && /the key does not match the list/.test(wrong.out), `${NO_KEY}: the list was read under a wrong key: ${wrong.out}`);
  assert.ok(!`${empty.out}${wrong.out}`.includes(KEY), 'the read printed its key');
});

// An unkeyed hash written in the test or the script would let anyone confirm a guessed phrase by
// hashing it; the keyed list lives in scripts/internal-names.json alone.
test('neither this test nor the script holds a hash of an internal phrase', () => {
  for (const f of [fileURLToPath(import.meta.url), SCRIPT]) {
    const t = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    assert.doesNotMatch(t, /[0-9a-fA-F]{64}/, `${NO_KEY}: ${path.basename(f)} holds a 64-character hex run`);
  }
});
