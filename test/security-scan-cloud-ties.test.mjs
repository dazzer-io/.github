// The cloud-tie guard (security-scan/cloud-ties/guard.mjs): the rules it builds from words.json,
// the predicates it judges each engine finding by, the coverage and copy checks, the standing
// no-drift comparison and the switch. Pure and without Docker: a finding is made here as the engine
// reports one (rule, path, start and end line), and the git-level tests build their own repositories in
// temporary folders. The engine itself is read by security-scan/cloud-ties/read.mjs probe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDocument } from 'yaml';
import {
  SEMGREP_IMAGE, MOUNT, WORDS_PATH, POLICY_FILE, COPY_FILE,
  checkWords, readWords, readPolicy, rulesOf, patternOf, jsRegExpOf, judgeOf, judge, engineLines,
  readSemgrepOutput, toRead, notRead, copyItem, driftItems, cloudTiesMode, semgrepArgs, includeOf, counterArgs, readInputs, scan,
} from '../security-scan/cloud-ties/guard.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOW = path.join(here, '..', '.github', 'workflows', 'security-scan.yml');
// The proof's own words, said only when one of these checks goes red.
const NOT_PROVEN = 'cloud-ties: not proven';
const PASSED = 'a new tie passed';

const WORDS = readWords();
const NO_POLICY = readPolicy(null, WORDS);
const policyOf = (object) => readPolicy(JSON.stringify(object), WORDS);

// The engine's findings over these files, as it reports them: each line a rule's regex matches.
function findingsOf(table, files) {
  const findings = [];
  for (const [file, text] of Object.entries(files)) {
    text.split('\n').forEach((line, index) => {
      table.forEach((rule, at) => {
        if (jsRegExpOf(rule.regex).test(line)) findings.push({ rule: at, path: file, line: index + 1, endLine: index + 1 });
      });
    });
  }
  return findings;
}

// The items the guard leaves standing for these head files.
function itemsOf(files, { policy = NO_POLICY, words = WORDS, base = {}, moves = new Map(), binaries = new Set(), findings } = {}) {
  const { table, isItem } = judgeOf(words, policy);
  const lines = (file) => (files[file] ?? null)?.split('\n') ?? null;
  return judge({
    findings: findings ?? findingsOf(table, files), table, isItem, linesOf: lines,
    baseLinesOf: (file) => base[file]?.split('\n') ?? null, moves, binaries,
  }).map((item) => item.message.replace(/: a new tie to .*$/, ''));
}

// ---------- the four the moves rest on, each seen red first ----------

test("a tie moved out of a cloud's place is refused", () => {
  const items = itemsOf({ 'scripts/deploy.sh': '#!/bin/sh\necho arn:aws:iam::1:role/x\n' }, {
    base: { 'clouds/aws/deploy.sh': '#!/bin/sh\necho arn:aws:iam::1:role/x\n' },
    moves: new Map([['scripts/deploy.sh', 'clouds/aws/deploy.sh']]),
  });
  assert.deepEqual(items, ['scripts/deploy.sh:2 aws-product aws'], `${NOT_PROVEN}: a tie moved out of Amazon's place got through`);
  const fromGuard = itemsOf({ 'b.mjs': 'const refused = /gcloud/;\n' }, {
    policy: policyOf({ guards: [{ path: 'a.mjs', line: 'const refused = /gcloud/;', reason: 'r' }] }),
    base: { 'a.mjs': 'const refused = /gcloud/;\n' }, moves: new Map([['b.mjs', 'a.mjs']]),
  });
  assert.deepEqual(fromGuard, ['b.mjs:1 google-product pipeline'], `${NOT_PROVEN}: a tie moved off a guard's line got through`);
  const fromUnread = itemsOf({ 'b.mjs': 'gcloud\n' }, { base: { 'docs/b.mjs': 'gcloud\n' }, moves: new Map([['b.mjs', 'docs/b.mjs']]) });
  assert.deepEqual(fromUnread, ['b.mjs:1 google-product pipeline'], `${NOT_PROVEN}: a tie moved out of a never-read path got through`);
});

test('a tie moved from one path outside every place to another is passed', () => {
  const items = itemsOf({ 'lib/run.mjs': 'export const host = "amazonaws.com";\n' }, {
    base: { 'tools/run.mjs': 'export const host = "amazonaws.com";\n' },
    moves: new Map([['lib/run.mjs', 'tools/run.mjs']]),
  });
  assert.deepEqual(items, [], `${NOT_PROVEN}: a tie that was already standing was refused for moving`);
  const added = itemsOf({ 'lib/run.mjs': 'export const host = "amazonaws.com";\ngcloud\n' }, {
    base: { 'tools/run.mjs': 'export const host = "amazonaws.com";\n' },
    moves: new Map([['lib/run.mjs', 'tools/run.mjs']]),
  });
  assert.deepEqual(added, ['lib/run.mjs:2 google-product pipeline'], `${NOT_PROVEN}: a tie added to a moved file got through`);
});

test('a binary file holding a match is ignored', () => {
  const items = itemsOf({ 'blob.bin': 'gs://bin\0\x01' }, { binaries: new Set(['blob.bin']) });
  assert.deepEqual(items, [], `${NOT_PROVEN}: a match inside a binary file was kept`);
});

test('an engine finding under .git/ is never kept', () => {
  const files = { '.git/logs/HEAD': 'commit: gcloud\n' };
  assert.deepEqual(itemsOf(files), [], `${NOT_PROVEN}: a finding under .git/ was kept as an item`);
  const readiness = rulesOf(WORDS, WORDS.selections.readiness);
  const kept = engineLines(findingsOf(readiness, { '.git/logs/HEAD': 'gcloud\n', 'a.mjs': 'gcloud\n' }), readiness, new Set(['a.mjs']));
  assert.deepEqual(kept, [{ path: 'a.mjs', line: 1, part: 'pipeline' }], `${NOT_PROVEN}: a finding under .git/ was kept in the no-drift reading`);
});

// ---------- the rules ----------

test('one rule per matcher shape', () => {
  assert.equal(patternOf({ token: 'gs://x.y' }), '(?i)gs://x\\.y');
  assert.equal(patternOf({ token: 'CLOUD_RUN_JOB', caseSensitive: true }), 'CLOUD_RUN_JOB');
  assert.equal(patternOf({ pattern: 'a+b', flags: 'i' }), '(?i)a+b');
  assert.equal(patternOf({ pattern: 'a+b', flags: '' }), 'a+b');
  assert.equal(patternOf({ pattern: 'a+b' }), 'a+b');
  assert.throws(() => patternOf({ pattern: 'a', flags: 'g' }), /none or i/);
  assert.throws(() => patternOf({ token: 'a', pattern: 'b' }), /exactly one/);
  assert.equal(patternOf({ regionalHost: { service: 'aiplatform', domain: 'googleapis.com' } }),
    '(?i)aiplatform(?:\\.(?:[a-z0-9-]|\\$\\{[^}\\n]*\\})+)*\\.googleapis\\.com');
  const program = jsRegExpOf(patternOf({ program: 'aws' }));
  assert.ok(program.test('spawn("aws", ["s3", "ls"])'));
  assert.ok(program.test('subprocess.run(["/usr/bin/aws.exe", "sts"])'));
  assert.ok(!program.test('const name = "aws";'));
  for (const rule of rulesOf(WORDS)) assert.match(rule.id, /^ct-\d+$/);
});

test("the regionalHost rule gives namesRegionalHost's answers over a whole text", () => {
  const rule = rulesOf(WORDS).find((one) => one.matcher.regionalHost);
  const found = ['aiplatform.googleapis.com', 'us-central1-aiplatform.googleapis.com', 'aiplatform.europe-west4.rep.googleapis.com',
    'aiplatform.${location}.rep.googleapis.com', 'aiplatform.${a.b}.googleapis.com', 'AIPLATFORM.GOOGLEAPIS.COM'];
  const missed = ['aiplatform.${location.rep.googleapis.com', 'aiplatform..googleapis.com', 'aiplatform.x y.googleapis.com',
    'aiplatform-googleapis.com', 'aiplatform.${a with\n}.googleapis.com'];
  for (const text of found) assert.ok(jsRegExpOf(rule.regex, 'm').test(text), `the regionalHost rule missed ${text}`);
  for (const text of missed) assert.ok(!jsRegExpOf(rule.regex, 'm').test(text), `the regionalHost rule found ${text}`);
});

// ---------- words.json ----------

test('words.json holds only what is true everywhere', () => {
  assert.deepEqual(WORDS.selections.readiness, ['google-product', 'google-signin', 'aws-product']);
  assert.deepEqual(WORDS.neverRead.map((entry) => Object.keys(entry)[0] + '=' + Object.values(entry)[0]),
    ['suffix=.md', 'segment=docs', 'segment=fixtures', 'name=pnpm-lock.yaml', 'suffix=.ledger', 'name=cloud-ties.json', 'name=cloud-words.json']);
  const text = fs.readFileSync(WORDS_PATH, 'utf8');
  for (const [shape, entry] of [['path', { path: 'a/b.mjs', reason: 'r' }], ['under', { under: 'a/', suffixes: ['.json'], reason: 'r' }], ['prefix', { prefix: 'a/', reason: 'r' }]]) {
    const words = JSON.parse(text);
    words.neverRead.push(entry);
    assert.throws(() => checkWords(words), /must hold exactly one of/, `words.json took a ${shape} entry`);
  }
  for (const key of ['guards', 'homes']) {
    const words = JSON.parse(text);
    words[key] = [{ path: 'a.mjs', line: 'x', reason: 'r' }];
    assert.throws(() => checkWords(words), /which it may not/, `words.json took ${key}`);
  }
  const words = JSON.parse(text);
  words.neverRead.push({ name: 'x', line: 'y', reason: 'r' });
  assert.throws(() => checkWords(words), /which it may not/, 'words.json took a guard-shaped never-read entry');
});

test('a copy one word off is not the copy', () => {
  const words = fs.readFileSync(WORDS_PATH);
  assert.deepEqual(copyItem(words, words), []);
  assert.deepEqual(copyItem(Buffer.from(words.toString('utf8').replace('"gcloud"', '"gcloudx"')), words).map((item) => item.message),
    [`${COPY_FILE} is not the copy of the scan's cloud words`]);
  assert.deepEqual(copyItem(null, words), []);
});

test('a made-up third cloud needs data alone', () => {
  const words = JSON.parse(fs.readFileSync(WORDS_PATH, 'utf8'));
  words.clouds.nimbus = { folders: ['nimbus'] };
  words.groups['nimbus-product'] = { cloud: 'nimbus', why: 'a cloud made up for this test', parts: [{ part: 'nimbus', matchers: [{ token: 'api.nimbus.example' }] }] };
  checkWords(words);
  const line = 'const host = "api.nimbus.example";\n';
  assert.deepEqual(itemsOf({ 'src/client.mjs': line }, { words }), ['src/client.mjs:1 nimbus-product nimbus']);
  assert.deepEqual(itemsOf({ 'infra/clouds/nimbus/client.mjs': line, 'lib/adapters/nimbus/client.mjs': line }, { words }), []);
  assert.deepEqual(itemsOf({ 'infra/clouds/aws/client.mjs': line }, { words }), ['infra/clouds/aws/client.mjs:1 nimbus-product nimbus']);
});

// ---------- the predicates ----------

test('a tie in a test is an item; in fixtures, prose or docs it is not', () => {
  const tie = 'gcloud run deploy\n';
  assert.deepEqual(itemsOf({ 'src/__tests__/a.mjs': tie, 'src/a.test.mjs': tie, 'svc/test_a.py': tie, 'packages/test-utils/a.mjs': tie }).sort(),
    ['packages/test-utils/a.mjs:1 google-product pipeline', 'src/__tests__/a.mjs:1 google-product pipeline', 'src/a.test.mjs:1 google-product pipeline', 'svc/test_a.py:1 google-product pipeline']);
  assert.deepEqual(itemsOf({ 'src/fixtures/a.mjs': tie, 'README.md': tie, 'docs/a.txt': tie }), []);
});

test('a whole-line comment and onlyIn pass', () => {
  assert.deepEqual(itemsOf({ 'a.mjs': '// gcloud\n', 'b.sh': '# gcloud\n', 'c.sql': '-- gcloud\n', 'd.mjs': '/* gcloud */ x\n' }), ['d.mjs:1 google-product pipeline']);
  assert.deepEqual(itemsOf({ 'a.yml': 'GCP_REGION: x\n' }), []);
  assert.deepEqual(itemsOf({ 'a.mjs': 'process.env.GCP_REGION\n' }), ['a.mjs:1 google-product platform']);
});

test('a policy holding one never-read entry of each shape passes each file its shape names', () => {
  const policy = policyOf({
    neverRead: [
      { suffix: '.snap', reason: 'r' }, { segment: 'vendor', reason: 'r' }, { inName: '.gen.', reason: 'r' },
      { name: 'special.txt', reason: 'r' }, { nameLike: '^x_.*\\.py$', reason: 'r' }, { path: 'one/file.mjs', reason: 'r' },
      { under: 'packages/eval/', suffixes: ['.json', '.jsonl'], exceptNames: ['package.json', 'tsconfig.json'], reason: 'r' },
      { prefix: 'tools/', reason: 'r' },
    ],
  });
  const tie = 'gcloud\n';
  const passed = ['a/b.snap', 'a/vendor/b.mjs', 'a/b.gen.mjs', 'a/special.txt', 'a/x_b.py', 'one/file.mjs', 'packages/eval/runs/a.jsonl', 'tools/deep/a.sh'];
  assert.deepEqual(itemsOf(Object.fromEntries(passed.map((file) => [file, tie])), { policy }), []);
  const beside = ['a/b.snap.mjs', 'a/vendored/b.mjs', 'a/b.gen', 'a/special.md.txt', 'a/y_b.py', 'one/file2.mjs',
    'packages/eval/runs/a.mjs', 'packages/eval/package.json', 'other/packages/eval/a.json', 'tool/a.sh'];
  assert.deepEqual(itemsOf(Object.fromEntries(beside.map((file) => [file, tie])), { policy }).sort(),
    beside.map((file) => `${file}:1 google-product pipeline`).sort());
});

test('the same file in two repositories: one policy naming the line passes it, the other refuses it', () => {
  const files = { 'scripts/check.mjs': 'const refused = /gcloud/;\n' };
  const naming = policyOf({ guards: [{ path: 'scripts/check.mjs', line: 'const refused = /gcloud/;', reason: 'r' }] });
  assert.deepEqual(itemsOf(files, { policy: naming }), []);
  assert.deepEqual(itemsOf(files, { policy: policyOf({}) }), ['scripts/check.mjs:1 google-product pipeline']);
});

test('a guard file with an unrelated tie, a home off its lineStarts, a tie over two lines and a guard line moved are each refused', () => {
  const policy = policyOf({
    guards: [{ path: 'scripts/check.mjs', line: 'const refused = /gcloud/;', reason: 'r' }],
    homes: [{ path: 'infra/clouds/gcp/plan-gate.mjs', cloud: 'aws', part: 'aws', lineStarts: ['"assertion.sub.startsWith(\'arn:aws:iam::'], reason: 'r' }],
  });
  assert.deepEqual(itemsOf({ 'scripts/check.mjs': 'const refused = /gcloud/;\nconst bucket = "gs://x";\n' }, { policy }), ['scripts/check.mjs:2 google-product files']);
  assert.deepEqual(itemsOf({ 'infra/clouds/gcp/plan-gate.mjs': '"assertion.sub.startsWith(\'arn:aws:iam::1\')"\nconst role = "arn:aws:iam::2";\n' }, { policy }),
    ['infra/clouds/gcp/plan-gate.mjs:2 aws-product aws']);
  const { table } = judgeOf(WORDS, policy);
  const rule = table.findIndex((one) => one.matcher.token === 'gcloud');
  assert.deepEqual(itemsOf({ 'scripts/check.mjs': 'const refused = /gcloud/;\nmore\n' }, { policy, findings: [{ rule, path: 'scripts/check.mjs', line: 1, endLine: 2 }] }),
    ['scripts/check.mjs:1 google-product pipeline']);
  assert.deepEqual(itemsOf({ 'scripts/other.mjs': 'const refused = /gcloud/;\n' }, { policy }), ['scripts/other.mjs:1 google-product pipeline']);
});

test("a place the policy names passes its cloud's words in that folder of that repository only", () => {
  const runners = policyOf({ places: [{ folder: 'infra/', cloud: 'google', reason: 'r' }] });
  assert.deepEqual(itemsOf({ 'infra/main.tf': 'gcloud\n' }, { policy: runners }), []);
  assert.deepEqual(itemsOf({ 'infra/main.tf': 'gcloud\n' }), ['infra/main.tf:1 google-product pipeline']);
  assert.deepEqual(itemsOf({ 'other/infra/main.tf': 'gcloud\n', 'infra/aws.tf': 'amazonaws.com\n' }, { policy: runners }).sort(),
    ['infra/aws.tf:1 aws-product aws', 'other/infra/main.tf:1 google-product pipeline']);
});

test('the place conventions', () => {
  assert.deepEqual(itemsOf({ 'deep/clouds/gcp/a.sh': 'gcloud\n', 'x/adapters/aws/a.mjs': 'amazonaws.com\n', 'clouds/sign-in/a.sh': 'gcloud\namazonaws.com\n', '.github/workflows/apply-azure.yml': 'azurerm\n' }), []);
  assert.deepEqual(itemsOf({ 'clouds/aws/a.sh': 'gcloud\n', '.github/workflows/apply-awsome.yml': 'azurerm\n' }).sort(),
    ['.github/workflows/apply-awsome.yml:1 azure-product azure', 'clouds/aws/a.sh:1 google-product pipeline']);
});

test("sign-in passes inside any cloud's place, as keptWithSignin reads a line", () => {
  const at = 'infra/clouds/aws/release/';
  assert.deepEqual(itemsOf({ [`${at}settings.env`]: 'FIREBASE_PROJECT=x\n' }), []);
  assert.deepEqual(itemsOf({ [`${at}settings.sh`]: 'gcloud auth\n' }), [`${at}settings.sh:1 google-product pipeline`]);
  assert.deepEqual(itemsOf({ [`${at}sign-in.mjs`]: 'export const firebaseSignIn = "https://accounts.google.com/o/oauth2/v2/auth";\n' }), []);
  assert.deepEqual(itemsOf({ [`${at}sign-in.mjs`]: 'export const signIn = "https://accounts.google.com/o/oauth2/v2/auth";\n' }), [`${at}sign-in.mjs:1 google-product identity`]);
});

// ---------- what the change is, read from a real repository ----------

// A repository of its own in a temporary folder, removed when the test ends.
function repositoryOf(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-ties-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (args, { input, buffer = false } = {}) => spawnSync('git', ['-C', dir, ...args], { input, encoding: buffer ? 'buffer' : 'utf8' });
  const must = (args) => {
    const result = git(args);
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const write = (files) => {
    for (const [file, content] of Object.entries(files)) {
      fs.rmSync(path.join(dir, file), { recursive: true, force: true });
      if (content === null) continue;
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), content);
    }
    must(['add', '--all']);
  };
  const commit = () => {
    must(['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--message', 'c']);
    return must(['rev-parse', 'HEAD']);
  };
  must(['init', '--quiet']);
  return { dir, git, must, write, commit };
}

// The items left standing in these files of a change read through readInputs. The engine's part is
// planted: it reads the files the guard hands it and no other, and reports every tie in them, as it
// does for a file the merge base does not hold.
function itemsRead({ git, must }, base, head, files) {
  const read = readInputs(git, base, head, fs.readFileSync(WORDS_PATH));
  const { table, isItem } = judgeOf(read.words, read.policy);
  const reading = toRead(read).filter((file) => files.includes(file));
  const linesAt = (sha) => (file) => must(['show', `${sha}:${file}`]).split('\n');
  const texts = Object.fromEntries(reading.map((file) => [file, linesAt(head)(file).join('\n')]));
  return judge({ ...read, findings: findingsOf(table, texts), table, isItem, linesOf: linesAt(head), baseLinesOf: linesAt(read.mergeBase) })
    .map((item) => item.message.replace(/: a new tie to .*$/, ''));
}

const TIE = 'export const tool = "gcloud";\n';
const FILLER = Array.from({ length: 12 }, (_, at) => `export const line${at} = ${at};\n`).join('');

for (const attribute of ['-diff', 'binary']) {
  test(`a text file the change's own .gitattributes marks ${attribute} is read, and a real binary is left out`, (t) => {
    const repository = repositoryOf(t);
    repository.write({ 'keep.txt': 'x\n' });
    const base = repository.commit();
    repository.write({
      '.gitattributes': `src/deploy.mjs ${attribute}\nblob.bin diff\n`,
      'src/deploy.mjs': TIE,
      'blob.bin': Buffer.from('gs://bin\0\x01\n'),
    });
    assert.deepEqual(itemsRead(repository, base, repository.commit(), ['src/deploy.mjs', 'blob.bin']), ['src/deploy.mjs:1 google-product pipeline'],
      `${PASSED}: a change took its own file out of the reading, or a binary was read`);
  });
}

test('a copy of a file holding a tie is judged as an added file', (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'a.mjs': TIE + FILLER });
  const base = repository.commit();
  repository.write({ 'a.mjs': `${TIE}${FILLER}export const more = 1;\n`, 'b.mjs': TIE + FILLER });
  assert.deepEqual(itemsRead(repository, base, repository.commit(), ['b.mjs']), ['b.mjs:1 google-product pipeline'], `${PASSED}: in a copied file`);
});

test('a file moved to two places keeps its tie in one of them', (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'a.mjs': TIE + FILLER });
  const base = repository.commit();
  repository.write({ 'a.mjs': null, 'b.mjs': TIE + FILLER, 'c.mjs': TIE + FILLER });
  assert.equal(itemsRead(repository, base, repository.commit(), ['b.mjs', 'c.mjs']).length, 1, `${PASSED}: in the second place of a moved file`);
});

test('a moved file passes its standing tie once, and the same line pasted again is an item', (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'tools/run.mjs': TIE + FILLER });
  const base = repository.commit();
  repository.write({ 'tools/run.mjs': null, 'lib/run.mjs': TIE + FILLER });
  assert.deepEqual(itemsRead(repository, base, repository.commit(), ['lib/run.mjs']), [], 'a plain move was refused');
  repository.write({ 'lib/run.mjs': `${TIE}${FILLER}  ${TIE}` });
  assert.deepEqual(itemsRead(repository, base, repository.commit(), ['lib/run.mjs']), ['lib/run.mjs:14 google-product pipeline'],
    `${PASSED}: a standing line excused the same line pasted again`);
});

test('in a moved file one old line excuses every rule it matches, in line order whatever order the engine reports', () => {
  const twice = 'gcloud storage cp gs://x\n';
  const files = { 'lib/run.sh': `${twice}echo\n${twice}` };
  const { table } = judgeOf(WORDS, NO_POLICY);
  const items = itemsOf(files, {
    base: { 'tools/run.sh': twice }, moves: new Map([['lib/run.sh', 'tools/run.sh']]), findings: findingsOf(table, files).reverse(),
  });
  assert.ok(items.length > 1 && items.every((item) => item.startsWith('lib/run.sh:3 ')), `${PASSED}: the second line was excused: ${JSON.stringify(items)}`);
});

test('a symlink the change turns into a file is read', (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'keep.txt': 'x\n' });
  fs.symlinkSync('keep.txt', path.join(repository.dir, 'helper.mjs'));
  repository.must(['add', '--all']);
  const base = repository.commit();
  repository.write({ 'helper.mjs': TIE });
  assert.deepEqual(itemsRead(repository, base, repository.commit(), ['helper.mjs']), ['helper.mjs:1 google-product pipeline'], `${PASSED}: in a file that was a symlink`);
});

test('a submodule the change replaces by a file is read', (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'keep.txt': 'x\n' });
  const inner = repository.commit();
  repository.must(['update-index', '--add', '--cacheinfo', `160000,${inner},vendor`]);
  const base = repository.commit();
  repository.write({ vendor: TIE });
  assert.deepEqual(itemsRead(repository, base, repository.commit(), ['vendor']), ['vendor:1 google-product pipeline'], `${PASSED}: in a file that was a submodule`);
});

// The engine reads the checkout, not the commit. A stand-in for docker matches the guard's own rules
// over the files its --include patterns name, as they lie in the checkout.
const STAND_IN = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const mounts = args.flatMap((word, at) => (args[at - 1] === '-v' ? [word.split(':')[0]] : []));
const files = args.flatMap((word, at) => (args[at - 1] === '--include' ? [word.slice(1)] : []));
const { rules } = JSON.parse(fs.readFileSync(path.join(mounts[1], 'rules.yml'), 'utf8'));
const results = files.flatMap((file) => fs.readFileSync(path.join(mounts[0], file), 'utf8').split('\\n').flatMap((line, index) => rules
  .filter((rule) => new RegExp(rule['pattern-regex'].replace('(?i)', ''), 'i').test(line))
  .map((rule) => ({ check_id: rule.id, path: file, start: { line: index + 1 }, end: { line: index + 1 } }))));
process.stdout.write(JSON.stringify({ results, paths: { scanned: files }, errors: [] }));
`;

test("the engine reads the change's files as the commit holds them, whatever encoding its .gitattributes names", async (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'keep.txt': 'x\n' });
  const base = repository.commit();
  repository.write({ '.gitattributes': 'deploy.mjs text working-tree-encoding=UTF-16\n' });
  repository.write({ 'deploy.mjs': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(TIE, 'utf16le')]) });
  const head = repository.commit();
  assert.equal(repository.git(['show', `${head}:deploy.mjs`]).stdout, TIE);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-ties-test-bin-'));
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(bin, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(bin, 'docker'), STAND_IN, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  const { items } = await scan(['--target', repository.dir, '--base', base, '--head', head], {});
  assert.deepEqual(items.map((item) => item.message.replace(/: a new tie to .*$/, '')), ['deploy.mjs:1 google-product pipeline'],
    `${PASSED}: the engine read the file in an encoding the change chose`);
});

test("no checkout the guard makes runs a filter the change's .gitattributes asks for", async (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'keep.txt': 'x\n' });
  const base = repository.commit();
  repository.write({ '.gitattributes': 'deploy.mjs filter=mark\n', 'deploy.mjs': TIE });
  const head = repository.commit();
  // The checkout stands off the head, as a pull request's merge checkout does, so the guard's first
  // checkout writes the file. The machine's own filter leaves a mark outside the repository.
  repository.must(['checkout', '--quiet', '--detach', base]);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-ties-test-bin-'));
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(bin, { recursive: true, force: true });
  });
  const mark = path.join(bin, 'mark');
  repository.must(['config', 'filter.mark.smudge', `touch '${mark}' && cat`]);
  fs.writeFileSync(path.join(bin, 'docker'), STAND_IN, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  const { items } = await scan(['--target', repository.dir, '--base', base, '--head', head], {});
  assert.ok(!fs.existsSync(mark), `${NOT_PROVEN}: a filter the change asked for ran`);
  assert.deepEqual(items.map((item) => item.message.replace(/: a new tie to .*$/, '')), ['deploy.mjs:1 google-product pipeline'],
    `${PASSED}: the engine did not read the filtered file`);
});

test('a file git compares again under the new attributes does not stop the checkout', async (t) => {
  const repository = repositoryOf(t);
  repository.write({ '.gitattributes': 'deploy.mjs text eol=crlf\n', 'deploy.mjs': FILLER });
  const base = repository.commit();
  repository.write({ 'deploy.mjs': FILLER + TIE });
  const head = repository.commit();
  repository.must(['checkout', '--quiet', '--detach', base]);
  const file = path.join(repository.dir, 'deploy.mjs');
  assert.match(fs.readFileSync(file, 'utf8'), /\r\n/, 'the checkout did not convert the file');
  // Dated after the index, the file is never taken as unchanged by its date: git reads it again,
  // and with the conversion off its line ends look like an edit.
  const ahead = new Date(Date.now() + 10 * 60 * 1000);
  fs.utimesSync(file, ahead, ahead);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-ties-test-bin-'));
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(bin, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(bin, 'docker'), STAND_IN, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  const { items } = await scan(['--target', repository.dir, '--base', base, '--head', head], {});
  assert.deepEqual(items.map((item) => item.message.replace(/: a new tie to .*$/, '')), ['deploy.mjs:13 google-product pipeline'],
    `${NOT_PROVEN}: a file whose line ends the checkout converted stopped the scan: ${JSON.stringify(items)}`);
});

// ---------- coverage, Semgrep's output and the policy at the base ----------

test('a changed file missing from paths.scanned is not read; a binary and a symlink are skipped', (t) => {
  const repository = repositoryOf(t);
  repository.write({ 'old.mjs': FILLER, 'bin.png': Buffer.from('a\0b') });
  const base = repository.commit();
  fs.symlinkSync('new.mjs', path.join(repository.dir, 'link'));
  repository.write({ 'old.mjs': null, 'moved.mjs': `${FILLER}x\n`, 'bin.png': Buffer.from('a\0c'), 'new.mjs': 'x\n' });
  const changes = readInputs(repository.git, base, repository.commit(), fs.readFileSync(WORDS_PATH));
  assert.deepEqual([...changes.moves], [['moved.mjs', 'old.mjs']]);
  assert.deepEqual([...changes.binaries], ['bin.png']);
  assert.deepEqual(notRead(changes, new Set(['moved.mjs'])).map((item) => item.message), ['not read: new.mjs']);
});

test("Semgrep's output missing paths.scanned or a result's start.line cannot be read", () => {
  const table = rulesOf(WORDS);
  const good = { results: [{ check_id: 'rules.ct-0', path: 'a.mjs', start: { line: 2 }, end: { line: 2 } }], paths: { scanned: ['a.mjs'] }, errors: [] };
  assert.deepEqual(readSemgrepOutput(JSON.stringify(good), table).findings, [{ rule: 0, path: 'a.mjs', line: 2, endLine: 2 }]);
  assert.throws(() => readSemgrepOutput(JSON.stringify({ ...good, paths: {} }), table), /paths.scanned/);
  assert.throws(() => readSemgrepOutput(JSON.stringify({ ...good, results: [{ ...good.results[0], start: {} }] }), table), /start.line/);
  assert.throws(() => readSemgrepOutput(JSON.stringify({ ...good, results: [{ ...good.results[0], check_id: 'p.default.x' }] }), table), /did not build/);
  assert.throws(() => readSemgrepOutput('not json', table), /not JSON/);
});

test('the policy is read at the base, so a policy the change writes is refused for it', (t) => {
  const { git, write, commit } = repositoryOf(t);
  write({ 'keep.txt': 'x\n' });
  const base = commit();
  write({ [POLICY_FILE]: JSON.stringify({ guards: [{ path: 'a.mjs', line: 'gcloud', reason: 'r' }] }), 'a.mjs': 'gcloud\n' });
  const head = commit();
  const read = readInputs(git, base, head, fs.readFileSync(WORDS_PATH));
  assert.deepEqual(read.policy.guards, []);
  assert.ok(read.notes.some((note) => note.includes('its edits apply to later changes')));
  assert.deepEqual(itemsOf({ 'a.mjs': 'gcloud\n' }, { policy: read.policy }), ['a.mjs:1 google-product pipeline']);
  assert.deepEqual(readInputs(git, head, head, fs.readFileSync(WORDS_PATH)).policy.guards.length, 1);
});

// ---------- the standing no-drift reading ----------

test('the matchers are compared line by line, both ways, never by count', () => {
  const engine = [{ path: 'a.mjs', line: 1, part: 'pipeline' }, { path: 'b.mjs', line: 2, part: 'aws' }];
  const lines = (entries) => entries.map((entry) => JSON.stringify(entry)).join('\n');
  assert.deepEqual(driftItems(engine, { code: 0, stdout: lines(engine) }).items, []);
  assert.deepEqual(driftItems(engine, { code: 0, stdout: lines([...engine, { path: 'c.mjs', line: 3, part: 'aws' }]) }).items.map((item) => item.message),
    ['the matchers disagree: c.mjs:3 aws (counter only)']);
  assert.deepEqual(driftItems(engine, { code: 0, stdout: lines(engine.slice(1)) }).items.map((item) => item.message),
    ['the matchers disagree: a.mjs:1 pipeline (Semgrep only)']);
  assert.deepEqual(driftItems(engine, { code: 0, stdout: lines([{ path: 'a.mjs', line: 9, part: 'pipeline' }, engine[1]]) }).items.map((item) => item.message),
    ['the matchers disagree: a.mjs:1 pipeline (Semgrep only)', 'the matchers disagree: a.mjs:9 pipeline (counter only)']);
  assert.match(driftItems(engine, { code: 2, stdout: '' }).items[0].message, /^the counter did not run/);
  assert.match(driftItems(engine, { code: 0, stdout: `${lines(engine)}\n{"path":"a.mjs"}` }).items[0].message, /^the counter did not run: the counter printed a malformed line/);
  assert.deepEqual(driftItems(engine, { code: 0, stdout: lines(engine) }, new Set(['a.mjs'])).items.map((item) => item.message), ['not read: b.mjs']);
  assert.equal(policyOf({}).counter, null, 'a policy with no counter runs no drift reading');
  assert.throws(() => policyOf({ counter: { command: 'node c.mjs {sha}', image: 'node:24' } }), /pinned by its digest/);
});

// ---------- the switch ----------

test('the mode table', () => {
  const clouds = [undefined, '', '   ', 'advisory', 'Advisory', ' advisory ', 'blocking', ' Blocking ', 'blockign'];
  const cloudBlocks = { '   ': true, blocking: true, ' Blocking ': true, blockign: true };
  for (const security of [undefined, 'advisory', 'blocking']) {
    for (const cloud of clouds) {
      const read = cloudTiesMode(cloud, security);
      const expected = Boolean(cloudBlocks[cloud]) && security !== 'advisory';
      assert.equal(read.blocking, expected, `CLOUD_TIES_MODE ${JSON.stringify(cloud)} beside SECURITY_SCAN_MODE ${JSON.stringify(security)}`);
      if (security === 'blocking') for (const note of read.notes) assert.doesNotMatch(note, /SECURITY_SCAN_MODE/);
    }
  }
  assert.ok(cloudTiesMode(undefined, 'blocking').notes.includes('CLOUD_TIES_MODE is unset; read as report-only'));
  assert.match(cloudTiesMode('blockign', 'blocking').notes[0], /^CLOUD_TIES_MODE is "blockign"/);
});

// ---------- the containers ----------

test("guard.mjs's image is the Semgrep job's, with the job's git settings beside it", () => {
  const workflow = parseDocument(fs.readFileSync(WORKFLOW, 'utf8')).toJS();
  assert.equal(SEMGREP_IMAGE, workflow.jobs.semgrep.env.SEMGREP_IMAGE);
  const args = semgrepArgs({ name: 'cloud-ties-semgrep-1', target: '/t', rulesDir: '/r', baseline: 'b'.repeat(40) });
  const image = args.indexOf(SEMGREP_IMAGE);
  assert.deepEqual(args.slice(image - 10, image), ['-e', 'GIT_CONFIG_COUNT=2', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', `GIT_CONFIG_VALUE_0=${MOUNT}`,
    '-e', 'GIT_CONFIG_KEY_1=diff.renames', '-e', 'GIT_CONFIG_VALUE_1=false']);
  assert.ok(args.includes(`/t:${MOUNT}`) && args[args.indexOf('-w') + 1] === MOUNT);
  assert.deepEqual(args.slice(0, 4), ['run', '--rm', '--name', 'cloud-ties-semgrep-1']);
  for (const flag of ['--max-target-bytes', '--disable-nosem', '--no-git-ignore', '--json']) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf('--baseline-commit') + 1], 'b'.repeat(40));
});

test('the change scan narrows the engine\'s walk to the changed files, never naming them', () => {
  assert.deepEqual(['src/a.mjs', 'a b.txt', 'q?.txt', 'st*r.txt', '[x].txt', 'end ', 'back\\slash.txt'].map(includeOf),
    ['/src/a.mjs', '/a\\ b.txt', '/q\\?.txt', '/st\\*r.txt', '/\\[x\\].txt', '/end\\ ', '/back?slash.txt'],
    `${NOT_PROVEN}: a changed path's --include pattern is not anchored and escaped`);
  const args = semgrepArgs({ name: 'n', target: '/t', rulesDir: '/r', baseline: 'b'.repeat(40), includes: ['/a.mjs', '/b.mjs'] });
  assert.deepEqual(args.slice(-4), ['--include', '/a.mjs', '--include', '/b.mjs'], `${NOT_PROVEN}: the change scan's --include patterns are not passed`);
  assert.ok(!args.includes('--'), `${NOT_PROVEN}: the change scan names its files, so the engine reads them whatever their size`);
});

test("the counter's container: no network, no environment, the checkout read-only and nothing else", () => {
  const args = counterArgs({ name: 'cloud-ties-counter-1', target: '/t', image: 'node@sha256:' + 'a'.repeat(64), command: 'node c.mjs --at {sha}', sha: 'f'.repeat(40), uid: 501, gid: 20 });
  assert.deepEqual(args, ['run', '--rm', '--name', 'cloud-ties-counter-1', '--network', 'none', '--user', '501:20', '-v', `/t:${MOUNT}:ro`, '-w', MOUNT,
    'node@sha256:' + 'a'.repeat(64), 'node', 'c.mjs', '--at', 'f'.repeat(40)]);
});
