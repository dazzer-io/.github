// The job that runs the cloud-tie guard, cloud-ties in .github/workflows/security-scan.yml: the
// folders it hands Docker; its keys, its machine, its steps and its switch as GitHub reads it, held
// against the guard's own reading of the mode; its own three steps, run as GitHub runs them over a
// real change with a stand-in for docker that must be handed guard.mjs's engineRun arguments;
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
import { MOUNT, OUT, OUT_MOUNT, SEMGREP_IMAGE, cloudTiesMode, engineRun } from '../security-scan/cloud-ties/guard.mjs';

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

// ---------- what Docker is handed ----------

// A runner's Docker daemon may run in a container of its own sharing only $GITHUB_WORKSPACE, so a folder
// handed to a container from anywhere else reaches Semgrep empty, and the scan never runs.
const OUTSIDE_WORKSPACE = 'names a folder outside the workspace';
const GUARD_PATH = path.join(ROOT, 'security-scan', 'cloud-ties', 'guard.mjs');

// Every -v and --volume source in a run text, its quotes taken off, and every --mount.
function mountsOf(text) {
  const words = [...text.matchAll(/"[^"]*"|'[^']*'|[^\s\\]+/g)].map(([word]) => word.replace(/["']/g, ''));
  const found = [];
  words.forEach((word, at) => {
    if (word === '-v' || word === '--volume') found.push(words[at + 1] ?? '');
    else if (/^--volume=/.test(word)) found.push(word.slice('--volume='.length));
    else if (/^--mount\b/.test(word)) found.push(`--mount ${words[at + 1] ?? ''}`);
  });
  return found.map((mount) => (mount.startsWith('--mount') ? mount : mount.split(':')[0]));
}

function outsideWorkspace(job, guardText) {
  const problems = [];
  const sources = (job?.steps ?? []).flatMap((step) => mountsOf(String(step.run ?? '')));
  if (!sources.length) problems.push('the cloud-ties job hands no container a folder in its own run steps');
  for (const source of sources) {
    const inside = ['$GITHUB_WORKSPACE/', '${{ github.workspace }}/'].some((root) => source.startsWith(root)) && !source.split('/').includes('..');
    if (!inside) problems.push(`the cloud-ties job ${OUTSIDE_WORKSPACE}: ${source}`);
  }
  for (const word of ['tmpdir', 'mkdtemp']) if (guardText.includes(word)) problems.push(`guard.mjs ${OUTSIDE_WORKSPACE}: it reads ${word}`);
  if (/docker/i.test(guardText)) problems.push('guard.mjs names docker: a container is the workflow step\'s, never the guard\'s');
  return problems;
}

test('every folder the cloud-ties job hands a container lies in the workspace, and the guard starts none', () => {
  needJob();
  const problems = outsideWorkspace(JOB, fs.readFileSync(GUARD_PATH, 'utf8'));
  assert.deepEqual(problems, [], problems.join('; '));
});

test('kept cases: a mount under /tmp, one climbing out, a --mount, and a guard writing under the temp folder are each refused', () => {
  const step = (run) => ({ steps: [{ run }] });
  const at = (job, guardText = '') => outsideWorkspace(job, guardText).join('; ');
  assert.match(at(step('docker run -v "$GITHUB_WORKSPACE/target:/src" -v /tmp/rules:/rules x')), /outside the workspace: \/tmp\/rules$/);
  assert.match(at(step('docker run --volume="$GITHUB_WORKSPACE/../x:/src" x')), /outside the workspace: \$GITHUB_WORKSPACE\/\.\.\/x$/);
  assert.match(at(step('docker run --mount type=bind,source=/x,target=/y x')), /outside the workspace: --mount/);
  assert.match(at(step('docker run -v "${{ github.workspace }}/target:/src" x'), "mkdtempSync(join(tmpdir(), 'r-'))"), /guard\.mjs names a folder outside the workspace: it reads tmpdir/);
  assert.equal(at(step('docker run -v "$GITHUB_WORKSPACE/target:/src" x')), '');
});

// ---------- the job ----------

const [PREPARE, ENGINE, JUDGE] = JOB?.steps.slice(3) ?? [];
const GUARD_RUN = 'node .security-scan-source/security-scan/cloud-ties/guard.mjs';
const OUT_FOLDER = '"$GITHUB_WORKSPACE/cloud-ties"';

test('the cloud-ties job runs on every branch, after person-tokens, on the file\'s own machine, reading code alone', () => {
  needJob();
  assert.deepEqual(Object.keys(JOB), ['name', 'runs-on', 'timeout-minutes', 'permissions', 'continue-on-error', 'env', 'steps'],
    'the job holds another key: an if or a needs would skip it on one branch, and an output is not its own');
  assert.equal(JOB.name, 'Cloud ties (Semgrep)');
  const keys = Object.keys(JOBS);
  assert.deepEqual(keys.slice(keys.indexOf('person-tokens')), ['person-tokens', 'cloud-ties', 'security-scan']);
  for (const [id, job] of Object.entries(JOBS)) assert.equal(JOB['runs-on'], job['runs-on'], `the job's machine is not the job ${id}'s`);
  assert.deepEqual(JOB.env, { SEMGREP_IMAGE: JOBS.semgrep.env.SEMGREP_IMAGE }, "the job's image is not the semgrep job's");
  assert.equal(SEMGREP_IMAGE, JOB.env.SEMGREP_IMAGE, "guard.mjs's image is not the job's");
  // A job ended by its own limit cancels the whole run, whatever continue-on-error says; a step ended
  // by its own only fails the job, and the judge still runs.
  assert.ok(ENGINE['timeout-minutes'] < JOB['timeout-minutes'],
    `a slow engine would cancel the required run: its step is limited to ${ENGINE['timeout-minutes']} minutes, the job to ${JOB['timeout-minutes']}`);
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
  assert.equal(own.length, 6);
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

test('then the guard prepares, the engine reads, and the guard judges, handed the two switches and nothing else', () => {
  needJob();
  assert.deepEqual(Object.keys(PREPARE).sort(), ['name', 'run']);
  assert.equal(PREPARE.run, `${GUARD_RUN} prepare --target target --base "$BASE_SHA" --head "$HEAD_SHA" --out ${OUT_FOLDER}`);
  assert.deepEqual(Object.keys(ENGINE).sort(), ['name', 'run', 'timeout-minutes']);
  assert.deepEqual(Object.keys(JUDGE).sort(), ['env', 'if', 'name', 'run']);
  assert.equal(JUDGE.if, '${{ !cancelled() }}', 'an engine step that ran out of time would leave no judge to say the scan did not run');
  assert.deepEqual(JUDGE.env, { CLOUD_TIES_MODE: '${{ vars.CLOUD_TIES_MODE }}', SECURITY_SCAN_MODE: '${{ vars.SECURITY_SCAN_MODE }}' });
  assert.equal(JUDGE.run, `${GUARD_RUN} judge --target target --out ${OUT_FOLDER}`);
  assert.doesNotMatch(linesOf(TEXT, 'cloud-ties').join('\n'), /secrets[.[]/, 'the job names a secret');
});

// ---------- the job's own three steps, over a real change ----------

// Said when the steps, started where the job starts them, did not have the change read.
const NEVER = "the job's own steps never scanned the change";

// A stand-in for docker. It refuses a mount source that is not an absolute folder, and one at /src
// or /out that is not the checkout or the guard's folder in the workspace. Then it does the
// engine's work: it matches the rules read from /out over the files its --include patterns name in
// the checkout and writes the answer where --output says. It logs its arguments, and exits as
// `exit` says, writing no answer when that is not 0.
const dockerOf = ({ target, out, log, exit }) => `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
const want = { ${JSON.stringify(MOUNT)}: ${JSON.stringify(fs.realpathSync(target))}, ${JSON.stringify(OUT_MOUNT)}: ${JSON.stringify(out)} };
const mounts = new Map(args.flatMap((word, at) => (args[at - 1] === '-v' ? [word.split(':').slice(0, 2).reverse()] : [])));
for (const [at, source] of mounts) {
  const folder = path.isAbsolute(source) && fs.existsSync(source) && fs.statSync(source).isDirectory();
  if (!folder || fs.realpathSync(source) !== fs.realpathSync(want[at] ?? '/')) {
    process.stderr.write('docker: "' + source + '" at ' + at + ' is not the folder the job means\\n');
    process.exit(125);
  }
}
if (${exit} !== 0) process.exit(${exit});
const root = mounts.get(${JSON.stringify(MOUNT)});
const inOut = (file) => path.join(mounts.get(${JSON.stringify(OUT_MOUNT)}), path.relative(${JSON.stringify(OUT_MOUNT)}, file));
const files = args.flatMap((word, at) => (args[at - 1] === '--include' ? [word.slice(1)] : []));
const { rules } = JSON.parse(fs.readFileSync(inOut(args[args.indexOf('--config') + 1]), 'utf8'));
const results = files.flatMap((file) => fs.readFileSync(path.join(root, file), 'utf8').split('\\n').flatMap((line, index) => rules
  .filter((rule) => new RegExp(rule['pattern-regex'].replace('(?i)', ''), 'i').test(line))
  .map((rule) => ({ check_id: rule.id, path: file, start: { line: index + 1 }, end: { line: index + 1 } }))));
fs.writeFileSync(inOut(args[args.indexOf('--output') + 1]), JSON.stringify({ results, paths: { scanned: files }, errors: [] }));
`;

// The folder the job's steps start in, which is GITHUB_WORKSPACE: the check's source as the sparse
// checkout leaves it, the change in target. The three steps' run lines, and the names they are
// handed, are the workflow's own.
function runTheJob(t, { base: baseFiles, head: headFiles, vars = {}, exit = 0 }) {
  needJob();
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-ties-job-')));
  t.after(() => fs.rmSync(box, { recursive: true, force: true }));
  const target = path.join(box, 'target');
  const out = path.join(box, 'cloud-ties');
  const bin = path.join(box, 'bin');
  const log = path.join(box, 'docker.log');
  fs.cpSync(path.join(ROOT, 'security-scan'), path.join(box, '.security-scan-source', 'security-scan'), { recursive: true });
  for (const dir of [target, bin]) fs.mkdirSync(dir);
  fs.writeFileSync(log, '');
  fs.writeFileSync(path.join(bin, 'docker'), dockerOf({ target, out, log, exit }), { mode: 0o755 });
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
  const handed = Object.fromEntries(Object.entries(JUDGE.env).map(([name, text]) => {
    const from = /^\$\{\{ vars\.([A-Z_]+) \}\}$/.exec(text)?.[1];
    assert.ok(from, `the judge's ${name} is ${text}, which this test does not evaluate`);
    return [name, vars[from] ?? ''];
  }));
  const said = [];
  let code;
  for (const step of [PREPARE, ENGINE, JUDGE]) {
    const r = spawnSync('bash', ['-e', '-c', step.run], {
      cwd: box, encoding: 'utf8',
      env: { ...env, ...JOB.env, ...(step === JUDGE ? handed : {}), GITHUB_WORKSPACE: box, BASE_SHA: base, HEAD_SHA: head, PATH: `${bin}${path.delimiter}${env.PATH}` },
    });
    said.push(`${r.stdout}${r.stderr}`);
    assert.ok(step === JUDGE || r.status === 0, `${step.name} failed: ${said.join('')}`);
    code = r.status;
  }
  const runs = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  // What the guard's own function builds from what prepare wrote: the arguments the step must hand docker.
  const includes = fs.existsSync(path.join(out, OUT.includes)) ? fs.readFileSync(path.join(out, OUT.includes), 'utf8').split('\0').slice(0, -1) : null;
  const built = includes && engineRun({ target, out, baseline: fs.readFileSync(path.join(out, OUT.baseline), 'utf8'), includes, image: JOB.env.SEMGREP_IMAGE });
  return { code, said: said.join(''), runs, built };
}
const ties = (said) => said.split('\n').filter((line) => /^::(?:warning|error) /.test(line));

test("the job's own steps have the change scanned by guard.mjs's own engine run, and name the tie it adds", (t) => {
  const { code, said, runs, built } = runTheJob(t, {
    base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const one = 1;\nexport const tool = "gcloud";\n' },
  });
  assert.deepEqual(runs, [built], `${NEVER}, or not with engineRun's arguments: ${said}`);
  assert.ok(built.includes('--include') && built.includes('/tools/run.mjs'), `${NEVER}: ${said}`);
  assert.equal(ties(said).length, 1, `${NEVER}: ${said}`);
  assert.match(said, /^::warning file=tools\/run\.mjs,line=2,title=cloud-ties::tools\/run\.mjs:2 google-product pipeline: a new tie to /m, `${NEVER}: ${said}`);
  assert.match(said, /^cloud-ties would block: 1$/m);
  assert.equal(code, 0, `the job failed while its switch is unset: ${said}`);
});

test('armed, the job\'s own steps pass a change adding no tie and fail one adding a tie', (t) => {
  const vars = { CLOUD_TIES_MODE: 'blocking', SECURITY_SCAN_MODE: 'blocking' };
  const clean = runTheJob(t, { base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const one = 1;\n' }, vars });
  assert.equal(clean.runs.length, 1, `${NEVER}: ${clean.said}`);
  assert.match(clean.said, /^cloud-ties would block: 0$/m, `${NEVER}: ${clean.said}`);
  assert.equal(clean.code, 0, clean.said);
  const tied = runTheJob(t, { base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const tool = "gcloud";\n' }, vars });
  assert.match(tied.said, /^::error file=tools\/run\.mjs,line=1,/m, `${NEVER}: ${tied.said}`);
  assert.equal(tied.code, 1, tied.said);
});

test('an engine that fails leaves the scan not run, never clean; a change with nothing to read starts no engine', (t) => {
  const failed = runTheJob(t, { base: { 'keep.txt': 'x\n' }, head: { 'tools/run.mjs': 'export const one = 1;\n' }, exit: 2 });
  assert.match(failed.said, /::warning title=cloud-ties::the scan did not run: the engine exited 2$/m, failed.said);
  assert.match(failed.said, /^cloud-ties would block: 1$/m, failed.said);
  const gone = runTheJob(t, { base: { 'keep.txt': 'x\n', 'gone.txt': 'gcloud\n' }, head: { 'gone.txt': null } });
  assert.deepEqual(gone.runs, [], gone.said);
  assert.match(gone.said, /^cloud-ties would block: 0$/m, gone.said);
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
