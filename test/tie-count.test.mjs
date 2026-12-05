// The tie count (tie-count/action.yml, tie-count/count.mjs): it reads every tracked file at a change's
// head and where the head meets its target, counts the lines tied to one cloud with one table and
// one map, and refuses a count that rose, naming each new line. Each judged repository's layout is
// built here from folders.json in a git repository under the system's temp folder; every project,
// account and store name planted is invented, and nothing reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const HOME = path.join(ROOT, 'tie-count');
const COUNT = path.join(HOME, 'count.mjs');
const TABLE = JSON.parse(fs.readFileSync(path.join(HOME, 'table.json'), 'utf8'));
const FOLDERS = JSON.parse(fs.readFileSync(path.join(HOME, 'folders.json'), 'utf8'));
const { readTree } = await import(COUNT);
const REFUSED = 'a new tie to one cloud was not refused';
const PASSED = 'a change that adds no tie was refused';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tie-count-'));
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
};
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd, env: GIT_ENV, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
};
// Writes { path: contents } into dir, a null contents removing the file.
const write = (dir, files) => {
  for (const [p, body] of Object.entries(files)) {
    const file = path.join(dir, p);
    if (body === null) { fs.rmSync(file); continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
};
const commit = (dir, message) => { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '--allow-empty', '-m', message); return git(dir, 'rev-parse', 'HEAD'); };
// A repository whose main holds `base`, checked out on a branch "change" holding `change` on top.
const changeOf = (base, change) => {
  const dir = tmp();
  git(dir, 'init', '-q');
  write(dir, base);
  commit(dir, 'base');
  git(dir, 'checkout', '-q', '-b', 'change');
  write(dir, change);
  commit(dir, 'change');
  return dir;
};
const repoName = (name) => `${FOLDERS.owner}/${name}`;
const policyFile = (value) => { const f = path.join(tmp(), 'policy.json'); fs.writeFileSync(f, JSON.stringify(value)); return f; };
const count = (dir, { name, repository = repoName(name), base = 'main', table, folders, env = {} } = {}) => {
  const args = [COUNT, '--root', dir, '--repository', repository, '--base', base];
  if (table) args.push('--table', policyFile(table));
  if (folders) args.push('--folders', policyFile(folders));
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...GIT_ENV, ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

// One invented tie per cloud, each a line of a program.
const TIES = {
  google: "export const machine = 'c3d-standard-8';",
  aws: "export const role = 'arn:aws:iam::123456789012:role/quillon-ci';",
  azure: "export const vault = 'https://quillon.vault.azure.net';",
};
// Each cloud's own words, as its folder would hold them.
const OWN = {
  google: 'REGISTRY=europe-docker.pkg.dev/quillon/images',
  aws: 'REGISTRY=123456789012.dkr.ecr.eu-north-1.amazonaws.com',
  azure: 'REGISTRY=quillon.azurecr.io',
};
// The folder name each cloud's folder takes, read back from the map's names.
const FOLDER_NAME = Object.fromEntries(['google', 'aws', 'azure'].map((cloud) => [cloud, Object.keys(FOLDERS.names).find((n) => FOLDERS.names[n] === cloud)]));
const NAMES = Object.keys(FOLDERS.repositories);
const entryOf = (name) => FOLDERS.repositories[name];
// The folder a repository keeps a cloud's setup in, or null when its map names none.
const cloudFolder = (name, cloud) => {
  const setup = (entryOf(name).setup ?? []).find((s) => s.folder.includes('<cloud>'));
  return setup ? setup.folder.replace('<cloud>', FOLDER_NAME[cloud]) : null;
};
const relative = (from, to) => { const r = path.posix.relative(path.posix.dirname(from), to); return r.startsWith('.') ? r : `./${r}`; };
// A repository's layout as its map names it: each cloud's folder holding that cloud's words, and
// each plug family a Google plug beside a tested sibling, both reached through the family's wrapper.
const layout = (name) => {
  const files = { 'README.md': '# Quillon\n', 'lib/app.mjs': 'export const app = 1;\n' };
  const entry = entryOf(name);
  for (const setup of entry.setup ?? []) {
    if (setup.folder.includes('<cloud>')) {
      for (const cloud of Object.keys(OWN)) files[`${setup.folder.replace('<cloud>', FOLDER_NAME[cloud])}cloud.env`] = `${OWN[cloud]}\n`;
    } else files[`${setup.folder}main.tf`] = 'resource "google_container_cluster" "quillon" {\n}\n';
  }
  for (const family of entry.families ?? []) Object.assign(files, familyFiles(family));
  return files;
};
// A family whose wrapper is Python holds Python plugs, so its plug, sibling and wrapper are Python.
const isPython = (family) => family.wrappers[0].endsWith('.py');
// A Python module path from one file to another, as a relative import names it.
const pyRelative = (from, to) => {
  const parts = path.posix.relative(path.posix.dirname(from), to.replace(/\.py$/, '')).split('/');
  const ups = parts.filter((p) => p === '..').length;
  return `${'.'.repeat(1 + ups)}${parts.slice(ups).join('.')}`;
};
const plugOf = (family) => `${family.path}${FOLDER_NAME.google}/${isPython(family) ? 'store.py' : 'plug.ts'}`;
const familyFiles = (family, { tested = true } = {}) => {
  const plug = plugOf(family);
  const [wrapper] = family.wrappers;
  if (isPython(family)) {
    const sibling = `${family.path}quill/store.py`;
    const files = {
      [plug]: "bucket = 'gs://quillon-files'\n",
      [sibling]: "store = 'local'\n",
      [wrapper]: `from ${pyRelative(wrapper, plug)} import bucket as cloud\nfrom ${pyRelative(wrapper, sibling)} import store as kept\n`,
    };
    if (tested) files[`${family.path}quill/test_store.py`] = 'from .store import store\n';
    return files;
  }
  const sibling = `${family.path}quill/plug.ts`;
  const files = {
    [plug]: "export const bucket = 'gs://quillon-files';\n",
    [sibling]: "export const store = 'local';\n",
    [wrapper]: `import * as cloud from '${relative(wrapper, plug.replace(/\.ts$/, '.js'))}';\nimport * as kept from '${relative(wrapper, sibling.replace(/\.ts$/, '.js'))}';\nexport { cloud, kept };\n`,
  };
  if (tested) files[`${family.path}quill/__tests__/plug.test.ts`] = "import { store } from '../plug';\n";
  return files;
};
const said = (out, key, from, to) => out.includes(`refused: a new tie to one cloud: ${key} rose from ${from} to ${to}`);

test('each judged repository refuses a planted tie for each cloud, naming the new line', () => {
  assert.deepEqual(NAMES.sort(), ['.github', 'checks', 'dazzer', 'runners', 'scheduler'], 'the map does not name the five judged repositories');
  for (const name of NAMES) {
    for (const [cloud, tie] of Object.entries(TIES)) {
      const dir = changeOf(layout(name), { 'lib/planted.mjs': `${tie}\n` });
      const { status, out } = count(dir, { name });
      assert.equal(status, 1, `${REFUSED}: ${name}, ${cloud}, exit ${status}\n${out}`);
      assert.ok(/refused: a new tie to one cloud: (\w+) rose/.exec(out)?.[1] === cloud, `${REFUSED} under ${cloud}: ${name}\n${out}`);
      assert.ok(out.includes(`lib/planted.mjs:1  `) && out.includes(tie), `${REFUSED} by name with its line: ${name}, ${cloud}\n${out}`);
    }
  }
});

test("the same line inside that cloud's own folder passes; where the map names no folder, it counts", () => {
  for (const name of NAMES) {
    for (const [cloud, tie] of Object.entries(TIES)) {
      const folder = cloudFolder(name, cloud) ?? `clouds/${FOLDER_NAME[cloud]}/`;
      const dir = changeOf(layout(name), { [`${folder}planted.mjs`]: `${tie}\n` });
      const { status, out } = count(dir, { name });
      if (cloudFolder(name, cloud)) assert.equal(status, 0, `${PASSED}: ${name}, ${cloud} inside ${folder}, exit ${status}\n${out}`);
      else assert.equal(status, 1, `${REFUSED}: ${name} names no cloud folder, yet ${folder} passed, exit ${status}\n${out}`);
    }
  }
});

test("a tie after a comment's close on its line counts", () => {
  const name = 'scheduler';
  for (const line of [`/* why */ ${TIES.google} /* end */`, `/*\n * why\n */ ${TIES.google}`]) {
    const dir = changeOf(layout(name), { 'lib/planted.mjs': `${line}\n` });
    const { status, out } = count(dir, { name });
    assert.equal(status, 1, `${REFUSED}: a tie behind a comment, exit ${status}\n${out}`);
    assert.ok(said(out, 'google', 0, 1), `${REFUSED} under google: ${JSON.stringify(line)}\n${out}`);
  }
});

test('a removed tie passes, and the count says it fell', () => {
  for (const name of NAMES) {
    const dir = changeOf({ ...layout(name), 'lib/old.mjs': `${TIES.aws}\n` }, { 'lib/old.mjs': null });
    const { status, out } = count(dir, { name });
    assert.equal(status, 0, `${PASSED}: ${name}, a removed tie, exit ${status}\n${out}`);
    assert.match(out, /aws 1 at the base, 0 here/, `a removed tie did not lower the count: ${name}\n${out}`);
  }
});

test("another cloud's words inside a cloud's folder count as crossed", () => {
  for (const name of NAMES.filter((n) => cloudFolder(n, 'google'))) {
    const dir = changeOf(layout(name), { [`${cloudFolder(name, 'google')}crossed.mjs`]: `${TIES.aws}\n` });
    const { status, out } = count(dir, { name });
    assert.equal(status, 1, `${REFUSED}: ${name}, Amazon's words in Google's folder, exit ${status}\n${out}`);
    assert.ok(said(out, 'crossed', 0, 1) && !/refused: a new tie to one cloud: aws/.test(out), `${REFUSED} as crossed alone: ${name}\n${out}`);
  }
});

test('the base is where the change meets its target, so a diverged branch is judged by its own lines alone', () => {
  const name = 'scheduler';
  // The target took a tie out after the change began: the change, still holding it, adds nothing.
  const dir = changeOf({ ...layout(name), 'lib/old.mjs': `${TIES.google}\n` }, { 'lib/app.mjs': 'export const app = 2;\n' });
  git(dir, 'checkout', '-q', 'main');
  write(dir, { 'lib/old.mjs': null, 'lib/more.mjs': `${TIES.azure}\n${TIES.aws}\n` });
  commit(dir, 'the target moves on');
  git(dir, 'checkout', '-q', 'change');
  let r = count(dir, { name });
  assert.equal(r.status, 0, `${PASSED}: the target's own removal was read as the change's, exit ${r.status}\n${r.out}`);
  // The change adds one tie while the target added two others: only the change's line is named.
  write(dir, { 'lib/planted.mjs': `${TIES.aws}\n` });
  commit(dir, 'plant');
  r = count(dir, { name });
  assert.equal(r.status, 1, `${REFUSED}: a diverged branch's own tie, exit ${r.status}\n${r.out}`);
  assert.ok(said(r.out, 'aws', 0, 1) && r.out.includes('lib/planted.mjs:1') && !r.out.includes('lib/more.mjs'), `${REFUSED} against the meeting point, naming the change's line alone\n${r.out}`);
});

test('both commits are counted with one policy: a widened table on unchanged code stays green', () => {
  const name = 'checks';
  const wide = structuredClone(TABLE);
  wide.groups['probe-widening'] = { cloud: 'google', why: 'a probe', parts: [{ part: 'probe', matchers: [{ token: 'quillstone' }] }] };
  const dir = changeOf({ ...layout(name), 'lib/stone.mjs': "export const stone = 'quillstone';\n" }, { 'lib/app.mjs': 'export const app = 2;\n' });
  const r = count(dir, { name, table: wide });
  assert.equal(r.status, 0, `${PASSED}: a widened table turned unchanged code red, exit ${r.status}\n${r.out}`);
  assert.match(r.out, /google 1 at the base, 1 here/, `the widened table was not read at both commits\n${r.out}`);
  // A table the change itself carries is never the one it is judged by.
  const own = changeOf(layout(name), { 'tie-count/table.json': '{"clouds":[],"groups":{}}\n', 'lib/planted.mjs': `${TIES.google}\n` });
  const mine = count(own, { name });
  assert.equal(mine.status, 1, `${REFUSED}: the change's own table judged it, exit ${mine.status}\n${mine.out}`);
});

test("a cloud folder that code outside it imports is no boundary, so its lines count", () => {
  for (const name of NAMES.filter((n) => cloudFolder(n, 'google'))) {
    const helper = `${cloudFolder(name, 'google')}scripts/helper.mjs`;
    const base = { ...layout(name), [helper]: `${TIES.google}\n` };
    const dir = changeOf(base, { 'lib/app.mjs': `import { machine } from '${relative('lib/app.mjs', helper)}';\nexport const app = machine;\n` });
    const { status, out } = count(dir, { name });
    assert.equal(status, 1, `${REFUSED}: ${name}, product code depending on ${helper}, exit ${status}\n${out}`);
    assert.ok(out.includes(`${helper}:1`), `${REFUSED} naming the hidden dependency's line: ${name}\n${out}`);
  }
});

test('every plug family: a cloud call inside the plug passes, a caller reaching it around the wrapper is refused', () => {
  const name = 'dazzer';
  const families = entryOf(name).families;
  assert.equal(families.length, 12, `the map does not name the twelve plug families: ${families.length}`);
  for (const family of families) {
    const plug = plugOf(family);
    const python = isPython(family);
    const inside = changeOf(layout(name), {
      [plug]: python ? "bucket = 'gs://quillon-files'\nmachine = 'c3d-standard-8'\n" : `export const bucket = 'gs://quillon-files';\n${TIES.google}\n`,
    });
    let r = count(inside, { name });
    assert.equal(r.status, 0, `${PASSED}: a cloud call inside ${family.path}, exit ${r.status}\n${r.out}`);
    // A caller beside the family's own folder, in the family's own language.
    const caller = python ? `${path.posix.dirname(path.posix.dirname(family.path))}/app.py` : 'lib/around.ts';
    const around = changeOf(layout(name), {
      [caller]: python
        ? `from ${pyRelative(caller, plug)} import bucket\naround = bucket\n`
        : `import { bucket } from '${relative(caller, plug.replace(/\.ts$/, '.js'))}';\nexport const around = bucket;\n`,
    });
    r = count(around, { name });
    assert.equal(r.status, 1, `${REFUSED}: a caller reaching ${family.path} around its wrapper, exit ${r.status}\n${r.out}`);
    assert.ok(r.out.includes(`${plug}:1`), `${REFUSED} naming the plug's line: ${family.path}\n${r.out}`);
  }
});

// Every way a script names a module: each reaches a cloud's folder, so the folder counts in full.
const HELPER = 'infra/clouds/gcp/scripts/helper.mjs';
const SCRIPT_FORMS = {
  'a dynamic import with a comment before its path': `const m = await import(/* webpackIgnore: true */ '../${HELPER}');`,
  'a dynamic import with its path on the next line': `const m = await import(\n  '../${HELPER}'\n);`,
  'a dynamic import with a comment line before its path': `const m = await import(\n  // loaded late\n  '../${HELPER}'\n);`,
  'a dynamic import with a trailing comment before its path': `const m = await import( // loaded late\n  '../${HELPER}');`,
  'a static import over several lines': `import {\n  machine,\n} from\n  '../${HELPER}';`,
  'a static import with a comment before its path': `import { machine } from /* the helper */ '../${HELPER}';`,
  'an export-from over several lines': `export {\n  machine,\n} from\n  /* the helper */\n  '../${HELPER}';`,
  'a require with a comment and a line break': `const m = require(\n  /* the helper */\n  '../${HELPER}');`,
  'a dynamic import whose path is joined at run time': `const m = await import('../infra/clouds/' + 'gcp/scripts/helper.mjs');`,
  'a dynamic import after a quoted word "from" on its line': `const label = 'from'; const m = await import('../${HELPER}');`,
  'a dynamic import between two comments on its line': `/* loaded late */ const m = await import('../${HELPER}'); /* see above */`,
  "a dynamic import after a block comment's close": `/*\n * loaded late\n */ const m = await import('../${HELPER}');`,
};
for (const [form, line] of Object.entries(SCRIPT_FORMS)) {
  test(`a script reaching a cloud folder through ${form} makes it count`, () => {
    const name = 'dazzer';
    const dir = changeOf({ ...layout(name), [HELPER]: `${TIES.google}\n` }, { 'lib/app.mjs': `${line}\nexport const app = 1;\n` });
    const { status, out } = count(dir, { name });
    assert.equal(status, 1, `${REFUSED}: ${form} reached ${HELPER} unseen, exit ${status}\n${out}`);
    assert.ok(out.includes(`${HELPER}:1`), `${REFUSED} naming the helper's line: ${form}\n${out}`);
  });
}

test('an import only a comment names does not make a cloud folder count', () => {
  const name = 'dazzer';
  const dir = changeOf({ ...layout(name), [HELPER]: `${TIES.google}\n` }, {
    'lib/app.mjs': `// import { machine } from '../${HELPER}';\n/*\n * await import('../${HELPER}')\n */\nexport const app = 1;\n`,
  });
  const { status, out } = count(dir, { name });
  assert.equal(status, 0, `${PASSED}: an import in a comment made the folder count, exit ${status}\n${out}`);
});

// Every way Python names a module, from beside the voice prints' family, around its wrapper.
const PY_FAMILY = 'services/voice-prints/stores/adapters/';
const PY_PLUG = `${PY_FAMILY}gcp/store.py`;
const PY_FORMS = {
  'a relative from-import of the plug': ['services/voice-prints/app.py', 'from .stores.adapters.gcp.store import bucket'],
  'a relative from-import of the plug module': ['services/voice-prints/app.py', 'from .stores.adapters.gcp import store'],
  'a relative from-import of the plug folder by name': ['services/voice-prints/app.py', 'from .stores.adapters import gcp'],
  'a from-import two dots up': ['services/voice-prints/api/app.py', 'from ..stores.adapters.gcp.store import bucket'],
  'an absolute import': ['services/voice-prints/app.py', 'import stores.adapters.gcp.store as cloud'],
  'an absolute from-import in parentheses over lines': ['services/voice-prints/app.py', 'from stores.adapters.gcp.store import (\n    bucket,  # the store\n)'],
  'a from-import continued with a backslash': ['services/voice-prints/app.py', 'from .stores.adapters.gcp.store \\\n    import bucket'],
  'an import after a colon': ['services/voice-prints/app.py', 'if True: import stores.adapters.gcp.store'],
  'an import after a semicolon': ['services/voice-prints/app.py', 'x = 1; import stores.adapters.gcp.store'],
  'importlib.import_module over lines': ['services/voice-prints/app.py', 'import importlib\ncloud = importlib.import_module(\n    ".stores.adapters.gcp.store", __package__)'],
  '__import__': ['services/voice-prints/app.py', "cloud = __import__('stores.adapters.gcp.store')"],
};
for (const [form, [caller, line]] of Object.entries(PY_FORMS)) {
  test(`a Python caller reaching a plug through ${form} makes it count`, () => {
    const name = 'dazzer';
    const dir = changeOf(layout(name), { [caller]: `${line}\n` });
    const { status, out } = count(dir, { name });
    assert.equal(status, 1, `${REFUSED}: ${form} reached ${PY_PLUG} unseen, exit ${status}\n${out}`);
    assert.ok(out.includes(`${PY_PLUG}:1`), `${REFUSED} naming the plug's line: ${form}\n${out}`);
  });
}

test('a Python import only a comment names does not make a plug count', () => {
  const name = 'dazzer';
  const dir = changeOf(layout(name), { 'services/voice-prints/app.py': '# from .stores.adapters.gcp.store import bucket\nx = 1\n' });
  const { status, out } = count(dir, { name });
  assert.equal(status, 0, `${PASSED}: a Python import in a comment made the plug count, exit ${status}\n${out}`);
});

// A cloud's command run as a process's program counts; the same quoted name anywhere else does not.
const PROGRAM_CALLS = {
  "spawnSync('aws', …)": ['lib/who.mjs', 'aws', "const who = spawnSync('aws', ['sts', 'get-caller-identity']);", 1],
  "spawnSync('az', …)": ['lib/who.mjs', 'azure', "const who = spawnSync('az', ['account', 'show']);", 1],
  'execFileSync with its program on the next line': ['lib/who.mjs', 'aws', "const who = execFileSync(\n  'aws',\n  ['sts', 'get-caller-identity'],\n);", 2],
  'spawn with a comment before its program': ['lib/who.mjs', 'azure', "const who = spawn(/* the cli */ 'az', ['account', 'show']);", 1],
  'execFile': ['lib/who.mjs', 'aws', "execFile('aws', ['sts', 'get-caller-identity'], done);", 1],
  'spawn with a list': ['lib/who.mjs', 'aws', "const who = Bun.spawn(['aws', 'sts', 'get-caller-identity']);", 1],
  'execa': ['lib/who.mjs', 'azure', "const who = await execa('az', ['account', 'show']);", 1],
  'execaSync with a path to the program': ['lib/who.mjs', 'aws', "const who = execaSync('/usr/local/bin/aws', ['sts', 'get-caller-identity']);", 1],
  'spawnSync of the Windows az.cmd': ['lib/who.mjs', 'azure', "const who = spawnSync('az.cmd', ['account', 'show']);", 1],
  'subprocess.run with a list': ['lib/who.py', 'aws', "who = subprocess.run(['aws', 'sts', 'get-caller-identity'])", 1],
  'subprocess.check_output with its list over lines': ['lib/who.py', 'azure', 'who = subprocess.check_output(\n    [\n        "az",  # the cli\n        "account",\n    ]\n)', 3],
  'subprocess.Popen with a list': ['lib/who.py', 'aws', "who = subprocess.Popen(['aws', 's3', 'ls'])", 1],
  'subprocess.call with a list': ['lib/who.py', 'azure', "subprocess.call(['az', 'account', 'show'])", 1],
};
for (const [form, [file, cloud, code, line]] of Object.entries(PROGRAM_CALLS)) {
  test(`a cloud's command run through ${form} counts for its cloud`, () => {
    const name = 'scheduler';
    const dir = changeOf(layout(name), { [file]: `${code}\n` });
    const { status, out } = count(dir, { name });
    assert.equal(status, 1, `${REFUSED}: ${form} ran ${cloud}'s command unseen, exit ${status}\n${out}`);
    assert.ok(said(out, cloud, 0, 1) && out.includes(`${file}:${line}  `), `${REFUSED} under ${cloud}, naming ${file}:${line}: ${form}\n${out}`);
  });
}

test('a quoted cloud command name that no process call runs does not count', () => {
  const name = 'scheduler';
  const dir = changeOf(layout(name), {
    'lib/names.mjs': "export const clouds = ['aws', 'gcp', 'az'];\nexport const isAmazon = (c) => c === 'aws';\nspawnSync('node', ['aws']);\nrun('az');\n",
    'lib/names.py': "CLOUDS = ['aws', 'az']\nsubprocess.run(['echo', 'aws'])\nsubprocess.run('az')\n",
  });
  const { status, out } = count(dir, { name });
  assert.equal(status, 0, `${PASSED}: a quoted cloud name outside a process call counted, exit ${status}\n${out}`);
});

test('a plug with no tested sibling beside it counts in full', () => {
  const name = 'dazzer';
  const [family] = entryOf(name).families;
  const plug = `${family.path}${FOLDER_NAME.google}/plug.ts`;
  const base = { ...layout(name) };
  delete base[`${family.path}quill/__tests__/plug.test.ts`];
  const dir = changeOf(base, { [plug]: `export const bucket = 'gs://quillon-files';\n${TIES.google}\n` });
  const { status, out } = count(dir, { name });
  assert.equal(status, 1, `${REFUSED}: a plug with no tested sibling, exit ${status}\n${out}`);
});

test('a checkout one commit deep fetches the base itself and keeps no credential', () => {
  const name = 'runners';
  const work = changeOf(layout(name), { 'lib/planted.mjs': `${TIES.azure}\n` });
  const origin = tmp();
  git(origin, 'init', '-q', '--bare');
  git(origin, 'config', 'uploadpack.allowReachableSHA1InWant', 'true');
  git(work, 'push', '-q', origin, 'main', 'change');
  const base = git(work, 'rev-parse', 'main');
  for (const named of ['main', base]) {
    const clone = path.join(tmp(), 'clone');
    git(tmp(), 'clone', '-q', '--depth', '1', '--branch', 'change', `file://${origin}`, clone);
    assert.equal(git(clone, 'rev-parse', '--is-shallow-repository'), 'true', 'the clone is not one commit deep');
    const r = count(clone, { name, base: named, env: { TIE_COUNT_TOKEN: 'invented-token' } });
    assert.equal(r.status, 1, `${REFUSED}: a clone one commit deep, base ${named}, exit ${r.status}\n${r.out}`);
    assert.ok(said(r.out, 'azure', 0, 1) && r.out.includes(base.slice(0, 12)), `${REFUSED} against the fetched base ${named}\n${r.out}`);
    const kept = spawnSync('git', ['-C', clone, 'config', '--get-regexp', 'extraheader'], { encoding: 'utf8', env: GIT_ENV });
    assert.equal(kept.stdout, '', `the checkout kept a credential: ${kept.stdout}`);
  }
});

test('a repository the map does not name is skipped with a line naming it', () => {
  const dir = changeOf(layout('checks'), { 'lib/planted.mjs': `${TIES.google}\n` });
  for (const repository of [repoName('quillon-harbour'), 'quillon-org/checks']) {
    const { status, out } = count(dir, { repository });
    assert.equal(status, 0, `an unmapped repository was judged: ${repository}, exit ${status}\n${out}`);
    assert.ok(out.includes(`skipped: ${repository} is not mapped`), `the skip does not name ${repository}\n${out}`);
  }
});

test('a selection reads only the groups it names: the readiness selection and every group, each line named', () => {
  const dir = changeOf({
    'lib/deploy.mjs': "run('gcloud', ['run', 'deploy']);\n",
    'lib/queues.mjs': "export const region = 'us-central1';\n",
    'lib/cluster.mjs': "export const cluster = 'gke-quillon';\n",
  }, {});
  const all = readTree({ root: dir, at: 'HEAD', table: TABLE, entry: {}, names: FOLDERS.names });
  const some = readTree({ root: dir, at: 'HEAD', table: TABLE, entry: {}, names: FOLDERS.names, groups: TABLE.selections.readiness });
  assert.ok(TABLE.selections.readiness.every((g) => typeof g === 'string' && TABLE.groups[g]), 'a selection holds something other than the names of groups the table holds');
  assert.deepEqual(some.lines.google.map((l) => l.path), ['lib/deploy.mjs'], 'the readiness selection read words outside its groups');
  assert.deepEqual(all.lines.google.map((l) => `${l.path}:${l.line} ${l.part}`).sort(), ['lib/cluster.mjs:1 test-machines', 'lib/deploy.mjs:1 pipeline', 'lib/queues.mjs:1 regions'], 'every group did not read every line');
});

test('what is not a tie is not counted: comments, prose, tests, fixtures, ledgers, lock files and stand-in settings', () => {
  const name = 'scheduler';
  const change = {
    'lib/calendar.mjs': "const events = 'https://www.googleapis.com/calendar/v3/calendars';\n// gcloud run deploy, a comment\n",
    'lib/store.env': 'AWS_ACCESS_KEY_ID=minio\nAWS_REGION=us-east-1\n',
    'db/0001_people.sql': 'ALTER TABLE people ADD COLUMN google_email text;\n',
    'infra/locals.tf': 'cors = local.google_cors\n',
    'docs/clouds.txt': `${TIES.google}\n`,
    'NOTES.md': `${TIES.aws}\n`,
    'lib/app.test.mjs': `${TIES.azure}\n`,
    'test/fixtures/plant.mjs': `${TIES.azure}\n`,
    '.github/cloud.ledger': `${TIES.google}\n`,
    'pnpm-lock.yaml': `${TIES.aws}\n`,
  };
  const dir = changeOf(layout(name), change);
  const { status, out } = count(dir, { name });
  assert.equal(status, 0, `${PASSED}: a line that is no tie was counted, exit ${status}\n${out}`);
});

test('a named exception passes as written and counts once its line is edited', () => {
  const name = '.github';
  const [exception] = entryOf(name).exceptions;
  const [line] = exception.lines;
  let r = count(changeOf(layout(name), { [exception.path]: `export const LIST = [\n  ${line}\n];\n` }), { name });
  assert.equal(r.status, 0, `${PASSED}: a named exception as written, exit ${r.status}\n${r.out}`);
  r = count(changeOf(layout(name), { [exception.path]: `export const LIST = [\n  ${line} 'google-github-actions/auth',\n];\n` }), { name });
  assert.equal(r.status, 1, `${REFUSED}: an edited exception line, exit ${r.status}\n${r.out}`);
});

test('the action counts with its own table and map, pinned, and hands the token to the count alone', () => {
  const action = parse(fs.readFileSync(path.join(HOME, 'action.yml'), 'utf8'));
  assert.equal(action.runs.using, 'composite', 'the action is not composite');
  const steps = action.runs.steps;
  for (const s of steps.filter((s) => s.uses)) assert.match(s.uses, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `the action does not pin ${s.uses} by its full commit id`);
  const run = steps.find((s) => s.run)?.run ?? '';
  assert.match(run, /\$TIE_ACTION\/count\.mjs/, 'the action does not run its own count.mjs');
  assert.match(run, /\$TIE_ACTION\/table\.json/, 'the action does not default to its own table');
  assert.match(run, /\$TIE_ACTION\/folders\.json/, 'the action does not default to its own map');
  const env = steps.find((s) => s.run).env;
  assert.equal(env.TIE_COUNT_TOKEN, '${{ inputs.token }}', 'the token does not reach the count through its environment');
  assert.equal(action.inputs.token.default, '${{ github.token }}', "the token is not the job's own");
  const pkg = JSON.parse(fs.readFileSync(path.join(HOME, 'package.json'), 'utf8'));
  for (const target of Object.values(pkg.exports)) assert.ok(fs.existsSync(path.join(HOME, target)), `the package exports a file it does not hold: ${target}`);
});
