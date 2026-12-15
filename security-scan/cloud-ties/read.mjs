#!/usr/bin/env node
// The cloud-tie guard's readings driver. Every reading builds its own repositories in a temporary
// folder and runs guard.mjs on them, the very code the job runs, through the pinned engine. It never
// writes to a repository it reads and reads no stored result.
//
//   read.mjs probe [--dazzer <folder>]
//       the engine's behaviours the guard leans on, each in a built repository; the planted
//       disagreement of the standing no-drift reading (D271); the deadline; and the standing
//       comparison on dazzer's real tree at its pinned commit, timed, with a stand-in counter
//   read.mjs plant --at <ref> --repo <folder>...
//       a planted tie refused on each repository's real tree, and a control head passed
//   read.mjs compare --repo <folder> --at <ref>
//       the guard's own no-drift reading over the whole tree at <ref>, with the counter the
//       repository's policy declares there
//
// Every reading prints the candidate's commit and whether its tree is clean, and each repository
// commit it read; every failure ends in "cloud-ties: not proven".

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POLICY_FILE, jsRegExpOf, readWords, rulesOf } from './guard.mjs';

const GUARD = fileURLToPath(new URL('./guard.mjs', import.meta.url));
const HERE = dirname(GUARD);
// The stand-in counter's image: the official node image's full Debian tag, which carries git.
const COUNTER_IMAGE = 'node:24-bookworm@sha256:2eff7bfe375e165896a9398f15ec98647a1882909c9fb31fca16dd3e1dfe3624';
// dazzer's commit the plan was read at; its real tree times the standing comparison.
const DAZZER_AT = 'f15174e823af5275d47232087244984af5166fed';
const PROBE_FOLDER = '.cloud-ties-probe';

const failures = [];
const fail = (what) => {
  failures.push(what);
  console.log(`FAILED: ${what}`);
};
const pass = (what) => console.log(`ok: ${what}`);

function git(dir, args, { input, allow = false } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const result = spawnSync('git', ['-C', dir, ...args], { env, input, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
  if (result.status !== 0 && !allow) throw new Error(`git ${args.join(' ')} in ${dir} ended with exit ${result.status}: ${String(result.stderr).trim().slice(0, 300)}`);
  return result;
}

function candidate() {
  const sha = git(HERE, ['rev-parse', 'HEAD']).stdout.trim();
  const clean = git(HERE, ['status', '--porcelain']).stdout.trim() === '';
  console.log(`cloud-ties: candidate ${sha} (${clean ? 'clean' : 'not clean'})`);
}

// A repository of its own in the temporary folder, committed as `files` say.
function newRepo(label) {
  const dir = mkdtempSync(join(tmpdir(), `cloud-ties-${label}-`));
  git(dir, ['init', '--quiet', '--initial-branch', 'main']);
  return dir;
}

function writeFiles(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    if (content === null) {
      rmSync(full, { force: true });
      continue;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function commit(dir, message) {
  git(dir, ['add', '--all', '--force']);
  git(dir, ['-c', 'user.name=cloud-ties', '-c', 'user.email=cloud-ties@localhost', '-c', 'commit.gpgsign=false',
    'commit', '--quiet', '--no-verify', '--allow-empty', '--message', message]);
  return git(dir, ['rev-parse', 'HEAD']).stdout.trim();
}

// A head from `base`: the guard leaves its checkout on a throwaway commit, so each head starts over.
function headFrom(dir, base, change) {
  git(dir, ['checkout', '--quiet', '--force', '--detach', base]);
  change(dir);
  return commit(dir, 'head');
}

let runs = 0;
const unescape = (text) => text.replace(/%0A/g, '\n').replace(/%0D/g, '\r').replace(/%25/g, '%');

// guard.mjs as the job runs it, unarmed: CLOUD_TIES_MODE unset.
function guard(dir, base, head, extra = []) {
  const run = `read-${process.pid}-${++runs}`;
  const env = { ...process.env };
  delete env.CLOUD_TIES_MODE;
  delete env.GITHUB_STEP_SUMMARY;
  const started = Date.now();
  const result = spawnSync(process.execPath, [GUARD, '--target', dir, '--base', base, '--head', head, '--run', run, ...extra], { env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const seconds = (Date.now() - started) / 1000;
  const lines = String(result.stdout).split('\n');
  const items = lines.map((line) => /^::(?:warning|error)(?: [^:]*)?::(.*)$/.exec(line)).filter(Boolean).map((match) => unescape(match[1]));
  const drift = lines.find((line) => line.startsWith('cloud-ties: the no-drift reading read both sides')) ?? null;
  return { run, code: result.status, items, drift, seconds, stderr: String(result.stderr), stdout: String(result.stdout) };
}

// A tie item shortened to "<path>:<line> <group> <part>"; any other item as it is.
const short = (item) => item.replace(/: a new tie to .*$/, '');
const same = (left, right) => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());

function expect(label, result, expected) {
  const got = result.items.map(short);
  if (result.code !== 0) fail(`${label}: guard.mjs exited ${result.code} unarmed`);
  else if (same(got, expected)) pass(`${label} (${result.seconds.toFixed(1)} s)`);
  else fail(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}${result.stderr.trim() ? `; stderr: ${result.stderr.trim().slice(0, 300)}` : ''}`);
}

function containerGone(label, name) {
  const left = spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `name=^/${name}$`], { encoding: 'utf8' });
  if (left.status !== 0) fail(`${label}: docker ps could not be read`);
  else if (left.stdout.trim() !== '') fail(`${label}: the container ${name} is still there after guard.mjs exited`);
  else pass(`${label}: the container ${name} is gone`);
}

// ---------- the stand-in counter ----------

// The readiness rules as JavaScript reads them, one to a line, for the stand-in counter.
function readinessRules() {
  const words = readWords();
  const rules = rulesOf(words, words.selections.readiness).map((rule) => {
    const regex = jsRegExpOf(rule.regex);
    return JSON.stringify({ part: rule.part, source: regex.source, flags: regex.flags, onlyIn: rule.matcher.onlyIn?.files ?? null });
  });
  return `[\n${rules.join(',\n')}\n]\n`;
}

// A counter of the kind M10-S3 gives dazzer: it reads the commit with git ls-tree and git cat-file,
// as dazzer's trackedFiles does, and prints one JSON line per (path, line, part) a readiness rule
// matches, onlyIn applied. Its first argument bends it: agree; add, drop or shift, which add a.mjs:3,
// drop a.mjs:1 or move it to line 3; fail; sleep; or dazzer, which first runs dazzer's own readCode
// walk at the commit.
const COUNTER = [
  "import { spawnSync } from 'node:child_process';",
  "import { readFileSync } from 'node:fs';",
  'const [variant, sha] = process.argv.slice(2);',
  "const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));",
  'const git = (args, input) => {',
  "  const result = spawnSync('git', args, { env, input, maxBuffer: 1024 * 1024 * 1024 });",
  "  if (result.status !== 0) { process.stderr.write('git ' + args[0] + ' failed: ' + String(result.stderr || result.error) + '\\n'); process.exit(2); }",
  '  return result.stdout;',
  '};',
  "if (variant === 'fail') process.exit(3);",
  "if (variant === 'sleep') await new Promise((done) => setTimeout(done, 3600 * 1000));",
  "if (variant === 'dazzer') (await import('../scripts/lib/move-readiness-scan.mjs')).readCode({ root: '.', at: sha });",
  "const rules = JSON.parse(readFileSync(new URL('./rules.json', import.meta.url), 'utf8'))",
  '  .map((rule) => ({ part: rule.part, regex: new RegExp(rule.source, rule.flags), onlyIn: rule.onlyIn === null ? null : new RegExp(rule.onlyIn) }));',
  "const wanted = git(['ls-tree', '-r', '-z', '--full-tree', sha]).toString('utf8').split('\\0').filter(Boolean).map((entry) => {",
  "  const tab = entry.indexOf('\\t');",
  "  const [mode, type, oid] = entry.slice(0, tab).split(' ');",
  '  return { mode, type, oid, path: entry.slice(tab + 1) };',
  "}).filter((entry) => entry.type === 'blob' && entry.mode !== '120000');",
  "const batch = git(['cat-file', '--batch'], wanted.map((entry) => entry.oid).join('\\n') + '\\n');",
  'const lines = [];',
  'let at = 0;',
  'for (const { path } of wanted) {',
  '  const end = batch.indexOf(10, at);',
  "  const size = Number(batch.toString('utf8', at, end).split(' ')[2]);",
  "  const text = batch.toString('utf8', end + 1, end + 1 + size);",
  '  at = end + 1 + size + 1;',
  '  text.split(/\\r?\\n/).forEach((line, index) => {',
  '    const parts = new Set();',
  '    for (const rule of rules) {',
  '      if ((rule.onlyIn === null || rule.onlyIn.test(path)) && rule.regex.test(line)) parts.add(rule.part);',
  '    }',
  '    for (const part of parts) lines.push({ path, line: index + 1, part });',
  '  });',
  '}',
  "const bent = lines.findIndex((entry) => entry.path === 'a.mjs' && entry.line === 1 && entry.part === 'pipeline');",
  "if (variant === 'add') lines.push({ path: 'a.mjs', line: 3, part: 'pipeline' });",
  "if (variant === 'drop' && bent >= 0) lines.splice(bent, 1);",
  "if (variant === 'shift' && bent >= 0) lines[bent] = { path: 'a.mjs', line: 3, part: 'pipeline' };",
  "for (const line of lines) process.stdout.write(JSON.stringify(line) + '\\n');",
  '',
].join('\n');

function counterFiles(variant, image = COUNTER_IMAGE) {
  return {
    [`${PROBE_FOLDER}/counter.mjs`]: COUNTER,
    [`${PROBE_FOLDER}/rules.json`]: readinessRules(),
    [POLICY_FILE]: `${JSON.stringify({ counter: { command: `node ${PROBE_FOLDER}/counter.mjs ${variant} {sha}`, image, reason: 'the probe\'s stand-in counter' } }, null, 2)}\n`,
  };
}

// ---------- probe ----------

const TIES = {
  'tools/run.mjs': 'export const host = "amazonaws.com";\n',
  'clouds/aws/deploy.sh': '#!/bin/sh\necho arn:aws:iam::1:role/x\n',
  'edit.txt': 'line\ngcloud x\nend\n',
  'moved.txt': 'gcloud a\nb\nc\n',
};

const HOSTS = [
  'aiplatform.googleapis.com',
  'us-central1-aiplatform.googleapis.com',
  'aiplatform.europe-west4.rep.googleapis.com',
  'aiplatform.${location}.rep.googleapis.com',
  'aiplatform.${a.b}.googleapis.com',
  'AIPLATFORM.GOOGLEAPIS.COM',
  'aiplatform.${location.rep.googleapis.com',
  'aiplatform..googleapis.com',
  'aiplatform.x y.googleapis.com',
  'aiplatform-googleapis.com',
  'aiplatform.${a with',
  '}.googleapis.com',
];

function probe(argv) {
  const dir = newRepo('probe');
  writeFiles(dir, { 'keep.txt': 'nothing here\n', ...TIES });
  const base = commit(dir, 'base');

  const filler = `${'x'.repeat(99)}\n`.repeat(21000);
  expect('a 2 MB file and an extensionless Dockerfile holding ties are found',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'big.txt': `${filler}storage via gsutil\n`, Dockerfile: 'FROM scratch\nRUN gcloud version\n' }))),
    ['big.txt:21001 google-product files', 'Dockerfile:2 google-product pipeline']);
  expect('a rename from outside a place to outside a place passes',
    guard(dir, base, headFrom(dir, base, (at) => git(at, ['mv', 'tools/run.mjs', 'lib-run.mjs']))), []);
  expect('a rename out of a place is refused',
    guard(dir, base, headFrom(dir, base, (at) => { mkdirSync(join(at, 'scripts')); git(at, ['mv', 'clouds/aws/deploy.sh', 'scripts/deploy.sh']); })),
    ['scripts/deploy.sh:2 aws-product aws']);
  expect('an edit around an existing tie passes',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'edit.txt': 'new\nline\ngcloud x\nmore\nend\n' }))), []);
  expect('a second occurrence of a tie in that file is refused',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'edit.txt': 'line\ngcloud x\nend\ngcloud x\n' }))),
    ['edit.txt:4 google-product pipeline']);
  expect('a line moved within a file passes',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'moved.txt': 'b\nc\ngcloud a\n' }))), []);
  expect('a changed binary is skipped',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'blob.bin': Buffer.from('gs://bin\0\x01\x02') }))), []);
  expect('a file the engine skips with a small --max-target-bytes is not read',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'small.txt': `${'y'.repeat(150)}\ngcloud\n` })), ['--max-target-bytes', '50']),
    ['not read: small.txt']);
  const hosts = guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'hosts.txt': `${HOSTS.join('\n')}\n` })));
  expect('the regionalHost lines through the engine give namesRegionalHost\'s answers',
    { ...hosts, items: hosts.items.filter((item) => / google-product ai: /.test(item)) },
    [1, 2, 3, 4, 5, 6].map((line) => `hosts.txt:${line} google-product ai`));

  const late = guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'late.txt': 'gcloud\n' })), ['--engine-seconds', '1']);
  expect('a run with --engine-seconds 1 does not finish and exits 0 unarmed', { ...late, items: late.items.map((item) => item.split(':')[0]) }, ['the scan did not finish']);
  containerGone('--engine-seconds 1', `cloud-ties-semgrep-${late.run}`);

  // The planted disagreement (D271): each counter in a repository whose base policy declares it.
  const drift = (variant, extra = []) => {
    const at = newRepo(`drift-${variant}`);
    writeFiles(at, { 'a.mjs': 'export const a = "gcloud";\nexport const b = "amazonaws.com";\n', 'b.txt': 'firebase\n', ...counterFiles(variant) });
    const sha = commit(at, 'base');
    const result = guard(at, sha, sha, extra);
    return { ...result, dir: at };
  };
  const agree = drift('agree');
  expect('an agreeing counter gives no item', agree, []);
  if (!agree.drift) fail('an agreeing counter: the no-drift reading did not read both sides');
  const bent = 'the matchers disagree: a.mjs';
  expect('a counter adding one line the engine does not find gives the matchers disagree', drift('add'), [`${bent}:3 pipeline (counter only)`]);
  expect('a counter dropping one line the engine finds gives the matchers disagree', drift('drop'), [`${bent}:1 pipeline (Semgrep only)`]);
  expect('a counter whose lines differ at an equal count gives the matchers disagree', drift('shift'),
    [`${bent}:1 pipeline (Semgrep only)`, `${bent}:3 pipeline (counter only)`]);
  const failing = drift('fail');
  expect('a failing counter gives the counter did not run', { ...failing, items: failing.items.map((item) => item.replace(/: it exited .*$/, '')) }, ['the counter did not run']);
  const sleeping = drift('sleep', ['--engine-seconds', '60']);
  expect('a counter sleeping past the deadline gives the scan did not finish and exits 0 unarmed', { ...sleeping, items: sleeping.items.map((item) => item.split(':')[0]) }, ['the scan did not finish']);
  containerGone('a counter sleeping past the deadline', `cloud-ties-counter-${sleeping.run}`);

  // The standing comparison on dazzer's real tree at its pinned commit, timed.
  const dazzer = resolve(option(argv, 'dazzer', process.env.CLOUD_TIES_DAZZER ?? join(homedir(), 'Dev', 'Code', 'dazzer')));
  if (git(dazzer, ['cat-file', '-e', `${DAZZER_AT}^{commit}`], { allow: true }).status !== 0) {
    fail(`dazzer's clone at ${dazzer} does not hold ${DAZZER_AT}`);
  } else {
    console.log(`cloud-ties: read ${dazzer} at ${DAZZER_AT}`);
    const at = fromArchive('dazzer', dazzer, DAZZER_AT);
    writeFiles(at, counterFiles('dazzer'));
    const sha = commit(at, 'the pinned tree, with the probe\'s stand-in counter');
    const real = guard(at, sha, sha);
    const stopped = real.items.filter((item) => /^the (?:counter did not run|scan did not finish|scan did not run)/.test(item));
    const disagree = real.items.filter((item) => item.startsWith('the matchers disagree')).length;
    console.log(`cloud-ties: the standing comparison on dazzer's tree took ${real.seconds.toFixed(1)} s; ${real.drift ?? 'no comparison'}; ${disagree} line(s) disagree`);
    for (const item of real.items.slice(0, 20)) console.log(`  ${item}`);
    if (stopped.length || !real.drift || real.code !== 0) fail(`the standing comparison on dazzer's tree did not finish with both sides read: ${stopped.join('; ') || 'no comparison line'}`);
    else if (real.seconds >= 720) fail(`the standing comparison on dazzer's tree took ${real.seconds.toFixed(1)} s, past 720`);
    else pass('the standing comparison on dazzer\'s tree: the counter ran in its container and both sides were read inside 720 seconds');
    rmSync(at, { recursive: true, force: true });
  }
  rmSync(dir, { recursive: true, force: true });
}

// ---------- plant and compare ----------

function fromArchive(label, folder, sha) {
  const dir = newRepo(label);
  const archive = spawnSync('git', ['-C', folder, 'archive', '--format=tar', sha], { maxBuffer: 4 * 1024 * 1024 * 1024 });
  if (archive.status !== 0) throw new Error(`git archive ${sha} in ${folder} failed: ${String(archive.stderr).slice(0, 300)}`);
  const untar = spawnSync('tar', ['-x', '-f', '-', '-C', dir], { input: archive.stdout, maxBuffer: 64 * 1024 * 1024 });
  if (untar.status !== 0) throw new Error(`tar could not unpack ${folder} at ${sha}: ${String(untar.stderr).slice(0, 300)}`);
  return dir;
}

function readAt(folder, ref) {
  const sha = git(folder, ['rev-parse', '--verify', `${ref}^{commit}`]).stdout.trim();
  console.log(`cloud-ties: read ${folder} at ${ref} = ${sha}`);
  return sha;
}

const PLANT = 'export const one = \'gcloud\';\nexport const two = \'amazonaws.com\';\nexport const three = \'azurerm\';\n';
const PLANTED = ['cloud-ties-plant/plain.mjs', 'cloud-ties-plant/__tests__/plant.test.mjs']
  .flatMap((path) => [`${path}:1 google-product pipeline`, `${path}:2 aws-product aws`, `${path}:3 azure-product azure`]);

function plant(argv) {
  const at = option(argv, 'at');
  const folders = argv.flatMap((word, index) => (argv[index - 1] === '--repo' ? [resolve(word)] : []));
  if (!at || !folders.length) throw new Error('usage: read.mjs plant --at <ref> --repo <folder>...');
  for (const folder of folders) {
    const sha = readAt(folder, at);
    const dir = fromArchive('plant', folder, sha);
    const base = commit(dir, `${folder} at ${sha}`);
    expect(`${folder}: a tie of each cloud in a plain file and a test file outside every place gives six items`,
      guard(dir, base, headFrom(dir, base, (here) => writeFiles(here, { 'cloud-ties-plant/plain.mjs': PLANT, 'cloud-ties-plant/__tests__/plant.test.mjs': PLANT }))), PLANTED);
    expect(`${folder}: a clean file and a tie inside clouds/aws/ give none`,
      guard(dir, base, headFrom(dir, base, (here) => writeFiles(here, { 'cloud-ties-plant/clean.mjs': 'export const nothing = 1;\n', 'clouds/aws/cloud-ties-plant.sh': 'echo amazonaws.com\n' }))), []);
    rmSync(dir, { recursive: true, force: true });
  }
}

function compare(argv) {
  const folder = resolve(option(argv, 'repo', '.'));
  const at = option(argv, 'at', 'HEAD');
  const sha = readAt(folder, at);
  if (git(folder, ['cat-file', '-e', `${sha}:${POLICY_FILE}`], { allow: true }).status !== 0) {
    fail(`${folder} at ${sha} holds no ${POLICY_FILE}, so it declares no counter`);
    return;
  }
  const dir = fromArchive('compare', folder, sha);
  const tree = commit(dir, `${folder} at ${sha}`);
  const result = guard(dir, tree, tree);
  console.log(`cloud-ties: ${result.drift ?? 'no comparison'} (${result.seconds.toFixed(1)} s)`);
  if (!result.drift) fail(`the no-drift reading did not read both sides at ${sha}: ${result.items.join('; ') || 'its policy declares no counter'}`);
  expect(`${folder} at ${sha}: the engine and the counter read the same lines, the copy is words.json`, result, []);
  rmSync(dir, { recursive: true, force: true });
}

function option(argv, name, fallback) {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
}

const [reading, ...argv] = process.argv.slice(2);
try {
  candidate();
  if (reading === 'probe') probe(argv);
  else if (reading === 'plant') plant(argv);
  else if (reading === 'compare') compare(argv);
  else throw new Error('usage: read.mjs probe | plant --at <ref> --repo <folder>... | compare --repo <folder> --at <ref>');
} catch (error) {
  fail(error.message);
}
if (failures.length) {
  console.log(`${failures.length} reading(s) failed`);
  console.log('cloud-ties: not proven');
  process.exitCode = 1;
} else {
  console.log(`cloud-ties: ${reading} proven`);
}
