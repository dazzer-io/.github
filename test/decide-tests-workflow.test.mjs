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
const NO_LEAK = 'the keyed job the required check waits on does not run the leak check';
// An action of this repository, called by its folder, runs the code of the change itself.
const LOCAL = /^\.\/[A-Za-z0-9_./-]+$/;
// The step that runs this repository's tests: node --test over test/*.test.mjs, its reporters set on the line.
const TESTS = (s) => /^\s*node --test\b.*\stest\/\*\.test\.mjs\s*$/m.test(s.run ?? '');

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

// The key-holding job: any code in a job can read every secret the job was handed from the runner's
// memory, so the one job handed the key runs the checkout and three readers of this repository's
// own alone, in this order, and nothing that installs a package or runs the tests.
const KEYED_STEPS = ['actions/checkout', './leak-check', 'run: node scripts/internal-names.mjs', './checklist'];
const NO_KEYED_JOB = 'the key reaches a job that runs more than the checkout and the keyed readers';
const keyedJob = (wf) => Object.entries(wf.jobs ?? {}).find(([, j]) => (j.steps ?? []).some((s) => s.uses === './checklist' && s.with?.mode === 'keyed'));

test('it holds a read-only token, keeps no credentials, and names one secret, the leak check\'s key, in the keyed job alone', () => {
  const t = read();
  const wf = parse(t);
  assert.deepEqual(wf.permissions, {}, 'the workflow\'s top grants a token');
  for (const j of jobs(wf)) assert.deepEqual(j.permissions, { contents: 'read' }, `the job ${j.check} grants other than contents: read`);
  const checkouts = jobs(wf).flatMap((j) => j.steps ?? []).filter((s) => s.uses?.startsWith('actions/checkout@'));
  assert.ok(checkouts.length && checkouts.every((s) => s.with?.['persist-credentials'] === false), 'the checkout keeps its credentials');
  const secrets = [...t.matchAll(/secrets\.[A-Za-z0-9_]+/g)].map((m) => m[0]);
  // Once each for the leak check, the internal-names read and the checklist's keyed mode.
  assert.deepEqual(secrets, ['secrets.LEAK_CHECK_KEY', 'secrets.LEAK_CHECK_KEY', 'secrets.LEAK_CHECK_KEY'], `the workflow reads a secret other than the leak check's key, or names it other than three times: ${JSON.stringify(secrets)}`);
  // The secrets context in any form: secrets.NAME, secrets['NAME'], the whole of it (toJSON(secrets)) or secrets: inherit.
  assert.doesNotMatch(JSON.stringify({ env: wf.env, defaults: wf.defaults }), /\bsecrets\b/, `${NO_KEYED_JOB}: the workflow's top hands a secret to every job`);
  const [id, keyed] = keyedJob(wf) ?? [];
  for (const [jid, job] of Object.entries(wf.jobs ?? {})) {
    if (jid === id) continue;
    assert.doesNotMatch(JSON.stringify(job), /\bsecrets\b/, `${NO_KEYED_JOB}: the job ${jid} refers to the secrets context`);
  }
  // The keyed job names the key alone, as secrets.LEAK_CHECK_KEY; any other secret, or the context read another way, is refused.
  assert.doesNotMatch(JSON.stringify(keyed ?? {}).replace(/\bsecrets\.LEAK_CHECK_KEY\b/g, ''), /\bsecrets\b/, `${NO_KEYED_JOB}: the keyed job ${id} reads a secret other than LEAK_CHECK_KEY, or the secrets context other than as secrets.LEAK_CHECK_KEY`);
});

test('the keyed job holds the checkout and the three keyed readers alone, and the required check fails unless it passed', () => {
  const wf = parse(read());
  const required = jobs(wf).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(required, MISSING);
  const found = keyedJob(wf);
  assert.ok(found, `${NO_KEYED_JOB}: no job runs ./checklist with mode: keyed`);
  const [id, job] = found;
  assert.notEqual(id, 'decide-tests', `${NO_KEYED_JOB}: the keyed reads run in the decide-tests job`);
  const steps = job.steps ?? [];
  assert.deepEqual(steps.map((s) => s.uses?.replace(/@.*/, '') ?? `run: ${s.run?.trim()}`), KEYED_STEPS, `${NO_KEYED_JOB}: its steps are ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.doesNotMatch(JSON.stringify(job), /npm|node_modules|setup-node|--test/, `${NO_KEYED_JOB}: the keyed job installs a package, sets up Node itself or runs the tests`);
  assert.equal(String(steps[0].with?.['fetch-depth']), '0', 'the keyed job\'s checkout does not bring every ref (fetch-depth: 0) for the leak check');
  assert.equal(steps[1].with?.key, '${{ secrets.LEAK_CHECK_KEY }}', `the leak check is not handed secrets.LEAK_CHECK_KEY: ${JSON.stringify(steps[1].with ?? {})}`);
  assert.equal(steps[2].env?.LEAK_CHECK_KEY, '${{ secrets.LEAK_CHECK_KEY }}', `the internal-names read is not handed secrets.LEAK_CHECK_KEY: ${JSON.stringify(steps[2].env ?? {})}`);
  assert.equal(steps[3].with?.['leak-check-key'], '${{ secrets.LEAK_CHECK_KEY }}', `the checklist's keyed mode is not handed secrets.LEAK_CHECK_KEY: ${JSON.stringify(steps[3].with ?? {})}`);
  assert.ok(steps.every((s) => s.if === undefined && s['continue-on-error'] === undefined) && job['continue-on-error'] === undefined && job.if === undefined, 'a keyed read carries if or continue-on-error, so it is no refusal');
  // A container or a service runs an image's code beside the key.
  assert.ok(job.container === undefined && job.services === undefined, `${NO_KEYED_JOB}: the keyed job runs a container or services: ${JSON.stringify({ container: job.container, services: job.services })}`);
  assert.ok([].concat(required.needs ?? []).includes(id), `decide-tests does not wait on the job ${id}`);
  // always(), not !cancelled(): a cancelled run still runs the required check, which then fails.
  assert.match(String(required.if), /^\$\{\{\s*always\(\)\s*\}\}$|^always\(\)$/, `decide-tests can be skipped, so read as passed, when the keyed job fails or the run is cancelled: its if reads ${JSON.stringify(required.if)}`);
  const gate = (required.steps ?? [])[0] ?? {};
  assert.ok(new RegExp(`^needs\\.${id}\\.result != 'success'$`).test(String(gate.if)) && /exit 1/.test(gate.run ?? ''), `the first step of decide-tests does not fail unless the job ${id} passed: ${JSON.stringify(gate)}`);
  const full = (required.steps ?? []).find((s) => s.uses === './checklist');
  assert.ok(full && full.with?.mode === undefined && full.with?.['leak-check-key'] === undefined, `the full checklist run is handed the key or the keyed mode: ${JSON.stringify(full?.with ?? {})}`);
  assert.equal(full.with?.['keyed-result'], `\${{ needs.${id}.result }}`, `the full checklist run is not handed the keyed job's result: ${JSON.stringify(full.with ?? {})}`);
  // And what the keyed run read of CL3, R8 and DA3, through the keyed job's output, so a keyed n/a is never a full pass.
  const keyedRead = steps[3];
  const [name] = Object.entries(job.outputs ?? {}).find(([, v]) => keyedRead.id && v === `\${{ steps.${keyedRead.id}.outputs.keyed-states }}`) ?? [];
  assert.ok(name, `the keyed job does not hand on the checklist's keyed-states as a job output: ${JSON.stringify(job.outputs ?? {})}`);
  assert.equal(full.with?.['keyed-states'], `\${{ needs.${id}.outputs.${name} }}`, `the full checklist run is not handed the keyed run's states: ${JSON.stringify(full.with ?? {})}`);
});

test('every action is pinned by commit and the tests run as test/*.test.mjs', () => {
  for (const u of jobs(parse(read())).flatMap((j) => [j.uses, ...(j.steps ?? []).map((s) => s.uses)]).filter(Boolean)) if (!LOCAL.test(u)) assert.match(u, /@[0-9a-f]{40}$/, `the action ${u} is not pinned by commit`);
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  assert.ok(job.steps?.some((s) => s.uses?.startsWith('actions/setup-node@')), 'the workflow sets up no Node');
  // Node 22 reads a bare folder (node --test test/) as one file and fails; the glob is
  // expanded by the shell, so every test file runs on any Node version.
  assert.ok(job.steps?.some(TESTS),
    'the decide-tests check cannot run the tests: the job does not run node --test test/*.test.mjs');
});

// The required check refuses a leak: the leak check runs in the keyed job the required check waits
// on, after a checkout that brings every branch and tag, reading the list beside the action (no
// hashes input), so a change adding a private name never reaches a green check.
test('the keyed job runs the leak check over every ref, as a refusal', () => {
  const [, job] = keyedJob(parse(read())) ?? [];
  assert.ok(job, `${NO_LEAK}: no keyed job`);
  const steps = job.steps ?? [];
  const leak = steps.findIndex((s) => s.uses === './leak-check');
  const checkout = steps.findIndex((s) => s.uses?.startsWith('actions/checkout@'));
  assert.ok(leak !== -1, `${NO_LEAK}: no step uses ./leak-check; the steps use ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.ok(checkout !== -1 && checkout < leak, `${NO_LEAK} over a checkout: the checkout is step ${checkout + 1}, the leak check step ${leak + 1}`);
  assert.equal(String(steps[checkout].with?.['fetch-depth']), '0', `${NO_LEAK} over every ref: the checkout fetches ${JSON.stringify(steps[checkout].with?.['fetch-depth'] ?? 1)} commit(s) deep, not every ref (fetch-depth: 0)`);
  assert.ok(!steps[leak].with?.hashes, `${NO_LEAK} against its own list: the step reads ${steps[leak].with?.hashes} instead of leak-check/hashes.json`);
  assert.ok(steps[leak].if === undefined && steps[leak]['continue-on-error'] === undefined, `${NO_LEAK} as a refusal: the step carries ${JSON.stringify({ if: steps[leak].if, 'continue-on-error': steps[leak]['continue-on-error'] })}`);
  // The list is keyed, so the step is handed the organisation's key; a fork's pull request gets none and reads red.
  assert.equal(steps[leak].with?.key, '${{ secrets.LEAK_CHECK_KEY }}', `the public name list can be checked without the key: the leak check step is not handed secrets.LEAK_CHECK_KEY, it reads ${JSON.stringify(steps[leak].with ?? {})}`);
});

// The tests write what they ran and what they covered, and the checklist reads it: the tests run
// with Node's coverage on, printing to the log and writing JUnit and LCOV into
// $RUNNER_TEMP/test-reports/node, and only then does the checklist step run, handed that folder.
test('the decide-tests check runs the tests with their reports before the checklist, which reads them', () => {
  const NO_REPORTS = 'decide-tests does not hand the checklist the reports of the tests it ran';
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  const steps = job.steps ?? [];
  const tests = steps.findIndex(TESTS);
  const checklist = steps.findIndex((s) => s.uses === './checklist');
  assert.ok(tests !== -1 && checklist !== -1 && tests < checklist, `${NO_REPORTS}: the tests are step ${tests + 1}, the checklist step ${checklist + 1}`);
  const line = (steps[tests].run ?? '').split('\n').find((l) => /node --test/.test(l)) ?? '';
  for (const [what, re] of [
    ['coverage', /--experimental-test-coverage\b/],
    ['the spec report to the log', /--test-reporter=spec --test-reporter-destination=stdout\b/],
    ['a JUnit report', /--test-reporter=junit --test-reporter-destination="\$RUNNER_TEMP\/test-reports\/[^"\s]+"/],
    ['an LCOV report', /--test-reporter=lcov --test-reporter-destination="\$RUNNER_TEMP\/test-reports\/[^"\s]+"/],
  ]) assert.match(line, re, `${NO_REPORTS}: the tests do not write ${what}: ${line}`);
  assert.equal(steps[checklist].with?.reports, '${{ runner.temp }}/test-reports', `${NO_REPORTS}: the checklist is handed ${JSON.stringify(steps[checklist].with ?? {})}`);
  assert.ok(steps[checklist].if === undefined && steps[checklist]['continue-on-error'] === undefined, `${NO_REPORTS} as a refusal: the checklist step carries if or continue-on-error`);
});

// The required check lints the workflows itself: scripts/actionlint.mjs runs over every workflow
// (no file named) before the tests.
test('the decide-tests check lints every workflow with actionlint before the tests', () => {
  const NO_LINT = 'decide-tests does not lint the workflows with scripts/actionlint.mjs';
  const job = jobs(parse(read())).find((j) => j.check === REQUIRED_CHECK);
  assert.ok(job, MISSING);
  const steps = job.steps ?? [];
  const lint = steps.findIndex((s) => s.run?.trim() === 'node scripts/actionlint.mjs');
  const tests = steps.findIndex(TESTS);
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
// can confirm a guessed phrase from the list. The keyed job runs it, handed the key; here it runs on an invented list under an invented key, over invented files.
const NO_KEY = 'the internal phrase list can be checked without the key';
const NAMES = 'the keyed job does not read for internal names with scripts/internal-names.mjs';
const SCRIPT = fileURLToPath(new URL('../scripts/internal-names.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixtures/internal-names/names.json', import.meta.url));
// The invented key the fixture list was made under; no real key is ever written here.
const KEY = 'invented-phrase-key-not-a-real-secret';

test('the keyed job reads for internal names after the leak check, handed the key', () => {
  const [, job] = keyedJob(parse(read())) ?? [];
  assert.ok(job, `${NAMES}: no keyed job`);
  const steps = job.steps ?? [];
  const names = steps.findIndex((s) => s.run?.trim() === 'node scripts/internal-names.mjs');
  const leak = steps.findIndex((s) => s.uses === './leak-check');
  assert.ok(names !== -1, `${NAMES}: no step runs node scripts/internal-names.mjs; the steps run ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.ok(leak !== -1 && leak < names, `${NAMES} after the leak check, which sets up Node: the leak check is step ${leak + 1}, the read step ${names + 1}`);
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

// The read goes through the leak check's matcher: a phrase in a tracked path, in fullwidth letters,
// split by a zero-width character or as a plural is read as the phrase, and a path finding is
// printed with its segment [hidden].
test('the internal-names read refuses a phrase in a path, in fullwidth letters, split by a zero-width character or as a plural, and prints the path hidden', () => {
  const forms = { 'fullwidth.md': 'the ｑｕｉｅｔ lantern\n', 'zero-width.md': 'a quiet\u200blantern and a qui\u200det lantern\n', 'plural.md': 'two quiet lanterns\n' };
  const r = run(repo({ 'docs/quiet-lantern.md': 'nothing here\n', ...forms }));
  assert.equal(r.status, 1, `${NO_KEY}: a planted path or spelling was not refused: ${r.out}`);
  assert.match(r.out, /docs\/\[hidden\]: a machinery phrase in its file or folder name \(hash [0-9a-f]{64}\)/, `${NO_KEY}: a tracked path carrying the phrase was missed or not printed [hidden]: ${r.out}`);
  for (const [f, t] of Object.entries(forms)) assert.match(r.out, new RegExp(`${f.replace('.', '\\.')}: a machinery phrase \\(hash [0-9a-f]{64}\\)`), `${NO_KEY}: the spelling ${JSON.stringify(t)} in ${f} was missed: ${r.out}`);
  assert.doesNotMatch(r.out, /quiet|lantern|ｑｕｉｅｔ/i, `the read printed the phrase it found: ${r.out}`);
  const clean = run(repo({ 'docs/quiet-lamp.md': 'a quiet lamp and a lit lantern\n' }));
  assert.equal(clean.status, 0, `${NO_KEY}: a clean file and path were refused: ${clean.out}`);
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
