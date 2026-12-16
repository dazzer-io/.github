// The job that runs the cloud-tie guard, cloud-ties in .github/workflows/security-scan.yml: its keys,
// its machine, its steps and its switch as GitHub reads it, held against the guard's own reading of
// the mode; its own run line, run as GitHub runs it over a real change with a stand-in for docker;
// and security-scan/outside-job.mjs, which holds that a change adding one job changes nothing else of
// that file, over texts planted in a temporary git repository. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { ENGINE_SECONDS, MOUNT, POLICY_FILE, SEMGREP_IMAGE, cloudTiesMode } from '../security-scan/cloud-ties/guard.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORKFLOW = '.github/workflows/security-scan.yml';
const OUTSIDE = path.join(ROOT, 'security-scan', 'outside-job.mjs');
const TEXT = fs.readFileSync(path.join(ROOT, WORKFLOW), 'utf8');
const JOBS = parse(TEXT).jobs;
// What outside-job.mjs says when it refuses.
const DIFFERS = 'the workflow differs outside the cloud-ties job';

const JOB = JOBS['cloud-ties'];
const needJob = () => assert.ok(JOB, `${WORKFLOW} has no job cloud-ties, so the guard runs nowhere`);

// A job's own lines, its key line first, the empty lines after it left out.
function linesOf(text, job) {
  const all = text.split('\n');
  const start = all.indexOf(`  ${job}:`);
  if (start < 0) return [];
  let end = start + 1;
  while (end < all.length && (all[end] === '' || all[end].startsWith('    '))) end++;
  while (all[end - 1] === '') end--;
  return all.slice(start, end);
}
// Its steps' text, one entry a step.
function stepTexts(job) {
  const lines = linesOf(TEXT, job);
  const steps = [];
  for (const line of lines.slice(lines.indexOf('    steps:') + 1)) {
    if (line.startsWith('      - ')) steps.push([]);
    steps.at(-1)?.push(line);
  }
  return steps.map((step) => step.join('\n').trimEnd());
}

// ---------- the job ----------

test('the cloud-ties job runs on every branch, after person-tokens, on the file\'s own machine, reading code alone', () => {
  needJob();
  assert.deepEqual(Object.keys(JOB), ['name', 'runs-on', 'timeout-minutes', 'permissions', 'continue-on-error', 'steps'],
    'the job holds another key: an if or a needs would skip it on one branch, and an env or an output is not its own');
  assert.equal(JOB.name, 'Cloud ties (Semgrep)');
  const keys = Object.keys(JOBS);
  assert.deepEqual(keys.slice(keys.indexOf('person-tokens')), ['person-tokens', 'cloud-ties', 'security-scan']);
  for (const [id, job] of Object.entries(JOBS)) assert.equal(JOB['runs-on'], job['runs-on'], `the job's machine is not the job ${id}'s`);
  // A job ended by its own limit cancels the whole run, whatever continue-on-error says; a step ended
  // by its own only fails the job. So the guard's step ends first, and after the guard's own deadline.
  const [step, whole] = [JOB.steps.at(-1)['timeout-minutes'], JOB['timeout-minutes']];
  assert.ok(step * 60 > ENGINE_SECONDS && step < whole,
    `a slow reading would cancel the required run: the guard's step is limited to ${step} minutes, its job to ${whole}, and the guard to ${ENGINE_SECONDS} seconds`);
  assert.deepEqual(JOB.permissions, { contents: 'read' });
});

test('the final job neither waits for cloud-ties nor is handed anything by it', () => {
  needJob();
  assert.deepEqual(JOBS['security-scan'].needs, ['plan', 'dependency-review', 'osv-scanner', 'gitleaks', 'semgrep', 'person-tokens']);
  assert.ok(JOB.steps.every((step) => !String(step.uses ?? '').includes('artifact')), 'the job hands an artifact on');
});

test('the job\'s first three steps are person-tokens\' own, byte for byte, every checkout pinned and keeping no credentials', () => {
  needJob();
  const own = stepTexts('cloud-ties');
  assert.equal(own.length, 4);
  assert.deepEqual(own.slice(0, 3), stepTexts('person-tokens').slice(0, 3));
  const checkouts = JOB.steps.filter((step) => step.uses);
  assert.equal(checkouts.length, 2);
  for (const step of checkouts) {
    assert.match(step.uses, /^actions\/checkout@[0-9a-f]{40}$/);
    assert.equal(step.with['persist-credentials'], false);
  }
  for (const line of linesOf(TEXT, 'cloud-ties').filter((l) => l.includes('uses:'))) assert.match(line, /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  assert.equal(checkouts[0].with['sparse-checkout'], 'security-scan');
  assert.equal(checkouts[1].with.path, 'target');
  assert.equal(checkouts[1].with['fetch-depth'], 0);
});

test('its last step runs the guard alone, handed the two switches and nothing else', () => {
  needJob();
  const step = JOB.steps.at(-1);
  assert.deepEqual(Object.keys(step).sort(), ['env', 'name', 'run', 'timeout-minutes']);
  assert.deepEqual(step.env, { CLOUD_TIES_MODE: '${{ vars.CLOUD_TIES_MODE }}', SECURITY_SCAN_MODE: '${{ vars.SECURITY_SCAN_MODE }}' });
  assert.equal(step.run, 'node .security-scan-source/security-scan/cloud-ties/guard.mjs --target target --base "$BASE_SHA" --head "$HEAD_SHA"');
  assert.doesNotMatch(linesOf(TEXT, 'cloud-ties').join('\n'), /secrets[.[]/, 'the job names a secret');
});

// ---------- the job's own run line, over a real change ----------

// Said when the run line, started where the job starts it, did not have the change read.
const NEVER = "the job's own run line never scanned the change";
const COUNTER_IMAGE = `node@sha256:${'a'.repeat(64)}`;

// Docker reads a mount source that is not an absolute path as the name of a volume, and hands the
// container that empty volume. This stand-in refuses one, and any source at /src but the checkout.
// Then it does each container's work in the folder mounted: the engine's, by matching the guard's
// rules over the files it is handed, and the counter's, by running its command. It logs each mount.
const dockerOf = ({ target, log }) => `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const engine = args.includes(${JSON.stringify(SEMGREP_IMAGE)});
const mounts = new Map(args.flatMap((word, at) => (args[at - 1] === '-v' ? [word.split(':').slice(0, 2).reverse()] : [])));
for (const [at, source] of mounts) {
  const folder = path.isAbsolute(source) && fs.existsSync(source) && fs.statSync(source).isDirectory();
  const held = folder && (at !== ${JSON.stringify(MOUNT)} || fs.realpathSync(source) === ${JSON.stringify(fs.realpathSync(target))});
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ by: engine ? 'engine' : 'counter', at, held }) + '\\n');
  if (!held) {
    process.stderr.write('docker: "' + source + '" at ' + at + ' is not an absolute folder holding the change\\n');
    process.exit(125);
  }
}
const root = mounts.get(${JSON.stringify(MOUNT)});
if (!engine) {
  const [program, ...rest] = args.slice(args.indexOf(${JSON.stringify(COUNTER_IMAGE)}) + 1);
  process.exit(spawnSync(program, rest, { cwd: root, stdio: 'inherit' }).status ?? 127);
}
const included = args.flatMap((word, at) => (args[at - 1] === '--include' ? [word.slice(1)] : []));
const files = included.length ? included : args.slice(args.indexOf('--') + 1);
const { rules } = JSON.parse(fs.readFileSync(path.join(mounts.get('/rules'), 'rules.yml'), 'utf8'));
const results = files.flatMap((file) => fs.readFileSync(path.join(root, file), 'utf8').split('\\n').flatMap((line, index) => rules
  .filter((rule) => new RegExp(rule['pattern-regex'].replace('(?i)', ''), 'i').test(line))
  .map((rule) => ({ check_id: rule.id, path: file, start: { line: index + 1 }, end: { line: index + 1 } }))));
process.stdout.write(JSON.stringify({ results, paths: { scanned: files }, errors: [] }));
`;

// The folder the job's last step starts in: the check's source as the sparse checkout leaves it, the
// change in target. The run line and the names it is handed are the workflow's own.
function runTheJob(t, { base: baseFiles, head: headFiles, vars = {} }) {
  needJob();
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-ties-job-'));
  t.after(() => fs.rmSync(box, { recursive: true, force: true }));
  const target = path.join(box, 'target');
  const bin = path.join(box, 'bin');
  const log = path.join(box, 'mounts.log');
  fs.cpSync(path.join(ROOT, 'security-scan'), path.join(box, '.security-scan-source', 'security-scan'), { recursive: true });
  for (const dir of [target, bin]) fs.mkdirSync(dir);
  fs.writeFileSync(log, '');
  fs.writeFileSync(path.join(bin, 'docker'), dockerOf({ target, log }), { mode: 0o755 });
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:GIT_|GITHUB_)/.test(name)));
  const git = (...args) => {
    const r = spawnSync('git', ['-C', target, '-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (files) => {
    for (const [file, text] of Object.entries(files)) {
      const full = path.join(target, file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      if (text === null) fs.rmSync(full);
      else fs.writeFileSync(full, text);
    }
    git('add', '--all');
    git('commit', '--quiet', '--message', 'c');
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet', '--initial-branch', 'main');
  const base = commit(baseFiles);
  const head = commit(headFiles);
  const step = JOB.steps.at(-1);
  const handed = Object.fromEntries(Object.entries(step.env).map(([name, text]) => {
    const from = /^\$\{\{ vars\.([A-Z_]+) \}\}$/.exec(text)?.[1];
    assert.ok(from, `the step's ${name} is ${text}, which this test does not evaluate`);
    return [name, vars[from] ?? ''];
  }));
  const r = spawnSync('bash', ['-e', '-c', step.run], {
    cwd: box, encoding: 'utf8', env: { ...env, ...handed, BASE_SHA: base, HEAD_SHA: head, PATH: `${bin}${path.delimiter}${env.PATH}` },
  });
  const mounts = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return { code: r.status, said: `${r.stdout}${r.stderr}`, mounts: mounts.filter(({ at }) => at === MOUNT) };
}
const ties = (said) => said.split('\n').filter((line) => /^::(?:warning|error) /.test(line));

test("the job's own run line has the change scanned, and names the tie it adds", (t) => {
  const { code, said, mounts } = runTheJob(t, {
    base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const one = 1;\nexport const tool = "gcloud";\n' },
  });
  assert.deepEqual(mounts, [{ by: 'engine', at: MOUNT, held: true }], `${NEVER}: ${said}`);
  assert.equal(ties(said).length, 1, `${NEVER}: ${said}`);
  assert.match(said, /^::warning file=tools\/run\.mjs,line=2,title=cloud-ties::tools\/run\.mjs:2 google-product pipeline: a new tie to /m, `${NEVER}: ${said}`);
  assert.match(said, /^cloud-ties would block: 1$/m);
  assert.equal(code, 0, `the job failed while its switch is unset: ${said}`);
});

test('armed, the job\'s own run line passes a change adding no tie and fails one adding a tie', (t) => {
  const vars = { CLOUD_TIES_MODE: 'blocking', SECURITY_SCAN_MODE: 'blocking' };
  const clean = runTheJob(t, { base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const one = 1;\n' }, vars });
  assert.deepEqual(clean.mounts, [{ by: 'engine', at: MOUNT, held: true }], `${NEVER}: ${clean.said}`);
  assert.match(clean.said, /^cloud-ties would block: 0$/m, `${NEVER}: ${clean.said}`);
  assert.equal(clean.code, 0, clean.said);
  const tied = runTheJob(t, { base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const tool = "gcloud";\n' }, vars });
  assert.match(tied.said, /^::error file=tools\/run\.mjs,line=1,/m, `${NEVER}: ${tied.said}`);
  assert.equal(tied.code, 1, tied.said);
});

// A change that only deletes a file leaves the change scan nothing to read, so the no-drift reading's
// two containers start by themselves.
test("the job's own run line hands the counter's container the change too", (t) => {
  const { code, said, mounts } = runTheJob(t, {
    base: {
      'keep.txt': 'x\n',
      'gone.txt': 'x\n',
      'tools/run.mjs': 'export const tool = "gcloud";\n',
      'count.mjs': "console.log(JSON.stringify({ path: 'tools/run.mjs', line: 1, part: 'pipeline' }));\n",
      [POLICY_FILE]: JSON.stringify({ counter: { command: 'node count.mjs {sha}', image: COUNTER_IMAGE, reason: 'r' } }),
    },
    head: { 'gone.txt': null },
  });
  assert.deepEqual(mounts.map(({ by, held }) => `${by} ${held}`).sort(), ['counter true', 'engine true'], `${NEVER}: ${said}`);
  assert.match(said, /read both sides: Semgrep 1 line\(s\), counter 1 line\(s\)$/m, `${NEVER}: ${said}`);
  assert.match(said, /^cloud-ties would block: 0$/m, said);
  assert.equal(code, 0, said);
});

// ---------- the switch ----------

// An expression as GitHub reads it, as far as this one needs: vars.NAME (an unset variable is ''),
// quoted text, == (strings compare ignoring case) and ||. Anything else throws, never a guess.
function evaluate(text, vars) {
  const body = /^\$\{\{ (.+) \}\}$/.exec(text)?.[1];
  if (body === undefined) throw new Error(`${text} is not one whole expression`);
  const read = (word) => {
    const name = /^vars\.([A-Z_]+)$/.exec(word)?.[1];
    if (name) return vars[name] ?? '';
    const quoted = /^'([^']*)'$/.exec(word)?.[1];
    if (quoted === undefined) throw new Error(`${text} reads ${word}, which this test does not evaluate`);
    return quoted;
  };
  return body.split(' || ').map((clause) => {
    const sides = clause.split(' == ');
    if (sides.length !== 2) throw new Error(`${text} holds ${clause}, which this test does not evaluate`);
    return read(sides[0]).toLowerCase() === read(sides[1]).toLowerCase();
  }).some(Boolean);
}

// The guard's own mode table. GitHub's expressions cannot trim, so advisory with spaces reads false
// where the guard reports only: the guard exits 0 there by itself.
const CLOUDS = [undefined, '', '   ', 'advisory', 'Advisory', ' advisory ', 'blocking', ' Blocking ', 'blockign'];
const SECURITIES = [undefined, 'advisory', 'blocking'];
function misread(text) {
  const wrong = [];
  for (const security of SECURITIES) {
    for (const cloud of CLOUDS) {
      const spaced = cloud === ' advisory ' && security !== 'advisory';
      const reportsOnly = !cloudTiesMode(cloud, security).blocking;
      if (spaced) assert.ok(reportsOnly, 'the guard blocks on advisory with spaces, which the job would not forgive');
      const want = reportsOnly && !spaced;
      const got = evaluate(text, { CLOUD_TIES_MODE: cloud, SECURITY_SCAN_MODE: security });
      if (got !== want) wrong.push(`CLOUD_TIES_MODE ${JSON.stringify(cloud)} beside SECURITY_SCAN_MODE ${JSON.stringify(security)} reads ${got}`);
    }
  }
  return wrong;
}

test('a failed cloud-ties job passes the run wherever the guard reports only, and fails it wherever the guard blocks', () => {
  needJob();
  const text = JOB['continue-on-error'];
  assert.equal(text, "${{ vars.CLOUD_TIES_MODE == '' || vars.CLOUD_TIES_MODE == 'advisory' || vars.SECURITY_SCAN_MODE == 'advisory' }}");
  assert.deepEqual(misread(text), []);
  for (const security of [undefined, 'blocking']) {
    assert.equal(evaluate(text, { SECURITY_SCAN_MODE: security }), true, 'an unset CLOUD_TIES_MODE leaves the job able to fail the run');
  }
});

test('kept cases: a switch that forgets the unset variable, and one that never blocks, are each read as wrong', () => {
  assert.ok(misread("${{ vars.SECURITY_SCAN_MODE == 'advisory' }}").some((row) => row.startsWith('CLOUD_TIES_MODE undefined beside SECURITY_SCAN_MODE "blocking"')));
  assert.ok(misread('${{ vars.CLOUD_TIES_MODE == vars.CLOUD_TIES_MODE }}').some((row) => row.startsWith('CLOUD_TIES_MODE "blocking" beside SECURITY_SCAN_MODE "blocking"')));
});

// ---------- nothing else in the file changes ----------

// The real file without the job, and a stand-in job to add to it, so every plant is made the same
// way whatever the real job says.
const real = linesOf(TEXT, 'cloud-ties');
const BASE = real.length ? TEXT.replace(`${real.join('\n')}\n\n`, '') : TEXT;
const STAND_IN = `  cloud-ties:
    # A comment of the job's own.
    name: Cloud ties
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo one

          echo two
`;
const NEXT = '  security-scan:\n    name: security-scan\n';
const before = (text, block) => text.replace(NEXT, () => `${block}${NEXT}`);
const CLEAN = before(BASE, `${STAND_IN}\n`);

// outside-job.mjs over a repository whose base holds one text of the workflow and whose head another.
function outside(base, head) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-job-'));
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    const git = (...args) => {
      const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    };
    const save = (text) => {
      fs.writeFileSync(path.join(dir, WORKFLOW), text);
      git('add', '--all');
      git('commit', '--quiet', '--allow-empty', '--message', 'a text of the workflow');
    };
    git('init', '--quiet', '--initial-branch', 'main');
    fs.mkdirSync(path.join(dir, path.dirname(WORKFLOW)), { recursive: true });
    save(base);
    git('branch', 'base');
    save(head);
    const r = spawnSync(process.execPath, [OUTSIDE, '--job', 'cloud-ties', '--after', 'person-tokens', '--base', 'base'], { cwd: dir, env, encoding: 'utf8' });
    return { code: r.status, said: `${r.stdout}${r.stderr}` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('one job inserted after person-tokens passes: the stand-in, and the real job', () => {
  assert.ok(CLEAN !== BASE, 'the stand-in job was not inserted');
  for (const [what, head] of [['the stand-in', CLEAN], ['the real job', TEXT]]) {
    const { code, said } = outside(BASE, head);
    assert.equal(code, 0, `${what}: ${DIFFERS}, or outside-job.mjs did not read it: ${said}`);
  }
});

// `why` is what the refusal must say beside its own words, so a crash is never read as a refusal.
function refused(name, head, why) {
  test(`kept case, refused: ${name}`, () => {
    assert.ok(head !== CLEAN && head !== BASE, 'the plant changed nothing, so this case would prove nothing');
    const { code, said } = outside(BASE, head);
    assert.ok(code === 1 && said.includes(DIFFERS) && why.test(said),
      `${DIFFERS}, by ${name}, and outside-job.mjs did not refuse it for that: exit ${code}, ${said}`);
  });
}
refused('a second job in the same hunk', before(BASE, `${STAND_IN}\n  quiet:\n    runs-on: ubuntu-latest\n    steps:\n      - run: exit 0\n\n`), /its jobs are/);
refused('a header comment edit', CLEAN.replace('# only what a change brings in', '# all that a change brings in'), /at line \d+/);
refused('a sibling\'s timeout-minutes edit', CLEAN.replace('    timeout-minutes: 5\n', '    timeout-minutes: 6\n'), /at line \d+/);
refused('the job appended last', `${BASE}\n${STAND_IN}`, /its jobs are/);
refused('a comment left between the job and the next one', before(BASE, `${STAND_IN}\n  # A line of nobody's.\n`), /at line \d+/);
