#!/usr/bin/env node
// The cloud-tie guard's readings driver. Every reading builds its own repositories in a temporary
// folder and runs the job's three steps on them, through the pinned engine: guard.mjs prepare, the
// engine's run through Docker with guard.mjs's engineRun (the workflow step's own arguments, with a
// container name for this machine), and guard.mjs judge. It never writes to a repository it reads
// and reads no stored result.
//
//   read.mjs probe [--name <container>]
//       the engine's behaviours the guard leans on, each in a built repository
//   read.mjs plant --at <ref> --repo <folder>... [--name <container>]
//       a planted tie refused on each repository's real tree, and a control head passed
//
// Every reading prints the candidate's commit and whether its tree is clean, and each repository
// commit it read; every failure ends in "cloud-ties: not proven".

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUT, engineRun } from './guard.mjs';

const GUARD = fileURLToPath(new URL('./guard.mjs', import.meta.url));
const HERE = dirname(GUARD);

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

let name = 'dotgithub-cloud-ties-semgrep';
const unescape = (text) => text.replace(/%0A/g, '\n').replace(/%0D/g, '\r').replace(/%25/g, '%');

// The job's three steps, unarmed: CLOUD_TIES_MODE unset, --out a folder of its own.
function guard(dir, base, head, { maxTargetBytes = 0 } = {}) {
  const env = { ...process.env };
  for (const variable of ['CLOUD_TIES_MODE', 'GITHUB_STEP_SUMMARY', 'GITHUB_WORKSPACE']) delete env[variable];
  const out = mkdtempSync(join(tmpdir(), 'cloud-ties-out-'));
  const node = (args) => spawnSync(process.execPath, [GUARD, ...args], { env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const started = Date.now();
  const prepared = node(['prepare', '--target', dir, '--base', base, '--head', head, '--out', out]);
  let engine = null;
  if (prepared.status === 0 && existsSync(join(out, OUT.includes))) {
    const includes = readFileSync(join(out, OUT.includes), 'utf8').split('\0').slice(0, -1);
    engine = spawnSync('docker', engineRun({ target: dir, out, baseline: readFileSync(join(out, OUT.baseline), 'utf8'), includes, maxTargetBytes, name }),
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    writeFileSync(join(out, OUT.exit), `${engine.status}\n`);
  }
  const result = node(['judge', '--target', dir, '--out', out]);
  const seconds = (Date.now() - started) / 1000;
  rmSync(out, { recursive: true, force: true });
  const items = String(result.stdout).split('\n').map((line) => /^::(?:warning|error)(?: [^:]*)?::(.*)$/.exec(line)).filter(Boolean).map((match) => unescape(match[1]));
  const stderr = [prepared.stdout, prepared.stderr, engine?.stderr ?? '', result.stderr].join('');
  return { code: prepared.status || result.status, items, seconds, stderr, stdout: String(result.stdout) };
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

function probe() {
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
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'small.txt': `${'y'.repeat(150)}\ngcloud\n` })), { maxTargetBytes: 50 }),
    ['not read: small.txt']);
  const hosts = guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'hosts.txt': `${HOSTS.join('\n')}\n` })));
  expect('the regionalHost lines through the engine give namesRegionalHost\'s answers',
    { ...hosts, items: hosts.items.filter((item) => / google-product ai: /.test(item)) },
    [1, 2, 3, 4, 5, 6].map((line) => `hosts.txt:${line} google-product ai`));
  expect('the engine passes the column firebase_uid and refuses firebase-admin',
    guard(dir, base, headFrom(dir, base, (at) => writeFiles(at, { 'sign.mjs': 'const id = row.firebase_uid ?? row.firebaseUid;\nimport admin from "firebase-admin";\n' }))),
    ['sign.mjs:2 google-signin signin_kept']);

  rmSync(dir, { recursive: true, force: true });
}

// ---------- plant ----------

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

function option(argv, name, fallback) {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
}

const [reading, ...argv] = process.argv.slice(2);
try {
  candidate();
  name = option(argv, 'name', name);
  if (reading === 'probe') probe();
  else if (reading === 'plant') plant(argv);
  else throw new Error('usage: read.mjs probe | plant --at <ref> --repo <folder>... [--name <container>]');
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
