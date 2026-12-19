// The public repository checklist (checklist/): items.json holds every item with its rule, its
// reader, the repositories it applies to and whether it is on; run.mjs reads a checkout against
// it. These tests build invented repositories in the system's temp folder, plant one fault at a
// time and watch each refused, read items.json's shape, and read this repository itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RUN = join(ROOT, 'checklist', 'run.mjs');
const ITEMS = join(ROOT, 'checklist', 'items.json');
const FAILS = 'a required checklist item fails and the change still passes';
const SHA = '0123456789abcdef'.repeat(3).slice(0, 40);
const HOME = 'https://raw.githubusercontent.com/dazzer-io/.github/main/brand/';

// R8, DA3 and CL3 read the organisation's machinery phrases from a keyed list, in the keyed run. Here they read the
// invented list test/decide-tests-workflow.test.mjs reads too, under the invented key it was made
// with; no real key or phrase is ever written here.
const NAMES = fileURLToPath(new URL('./fixtures/internal-names/names.json', import.meta.url));
const KEY = 'invented-phrase-key-not-a-real-secret';
const PHRASE = ['quiet', 'lantern'].join(' ');
const spawnRun = (env, root, args) => {
  const r = spawnSync(process.execPath, [RUN, '--root', root, ...args], { encoding: 'utf8', env });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const withoutKey = () => { const env = { ...process.env }; delete env.LEAK_CHECK_KEY; return env; };
// The items read in the keyed run of their own (--keyed), the one run handed the key.
const KEYED = ['CL3', 'R8', 'DA3'];
// A keyed run that read all three as passing, as it carries them to the full run.
const PASSED = KEYED.map((id) => `${id}=pass`).join(' ');
// The invented repository's checklist workflow: a keyed job reading CL3, R8 and DA3, and a full job
// handed its result and states, as the full run reads its caller's wiring.
const wired = ({ result = '${{ needs.keyed.result }}', states = '${{ needs.keyed.outputs.checklist }}', needs = 'keyed', output = '${{ steps.read.outputs.keyed-states }}', mode = 'keyed' } = {}) => `name: Checklist\non: pull_request\npermissions: {}\njobs:\n  keyed:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n    outputs:\n      checklist: ${output}\n    steps:\n      - id: read\n        uses: dazzer-io/.github/checklist@${SHA}\n        with:\n          mode: ${mode}\n  lint:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n    steps:\n      - run: echo lint\n  full:\n    needs: ${needs}\n    if: ${'${{ always() }}'}\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n    steps:\n      - uses: dazzer-io/.github/checklist@${SHA}\n        with:\n          keyed-result: ${result}\n          keyed-states: ${states}\n`;
// The calling workflow and job, as GitHub names them for every step.
const CALLER = { GITHUB_WORKFLOW_REF: 'lanternfold/lanternfold/.github/workflows/checklist.yml@refs/heads/main', GITHUB_JOB: 'full' };
// A full run is handed a keyed run's result of success, carrying three passes, unless a test says otherwise.
const run = (root, ...args) => spawnRun({ ...process.env, LEAK_CHECK_KEY: KEY, ...CALLER }, root, ['--names', NAMES, ...(args.includes('--keyed') || args.includes('--keyed-result') ? [] : ['--keyed-result', 'success', '--keyed-states', PASSED]), ...args]);
const write = (root, f, text) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text); };
const edit = (root, f, from, to) => write(root, f, readFileSync(join(root, f), 'utf8').replace(from, to));
const git = (root, ...args) => spawnSync('git', ['-c', 'user.name=Invented Maker', '-c', 'user.email=maker@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
const commitAll = (root, message) => { git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', message); };
// Invented personal data, built in pieces so this file holds none the privacy readers would find.
const MEMBER = ['owner', 'member', 'id'].join('_');
const WORK_LIST = `${JSON.stringify({ tasks: [{ [MEMBER]: 4127, assignee: 'Mira Quell', title: 'An invented task' }] }, null, 1)}\n`;
const ADDRESS = ['mira', 'lanternfold.io'].join('@');
// A second product noun, built in pieces so this file holds none the one-name reader would find.
const VARIANT = ['Dazzer', 'memory'].join(' ');
const BADGE = 'https://github.com/lanternfold/lanternfold/actions/workflows/ci.yml/badge.svg';
const QUICK = 'npm install --global lanternfold\nlanternfold init\nlanternfold add sencha\n';
// The invented plugin's install facts: one tool, Kettle, installed in one step and connected by none.
const KETTLE = 'kettle plugin install lanternfold';
const TOOLS = { tools: [{ id: 'kettle', installReminders: { steps: [{ kind: 'run', where: 'terminal', command: KETTLE }] } }], installConnection: { byTool: { kettle: { none: true } } } };
const GUIDE = `# Kettle\n\n## Install\n\n\`\`\`sh\n${KETTLE}\n\`\`\`\n\n## Sign in\n\nKettle opens its own sign-in the first time it reads the list.\n\n## Update\n\nUpdates arrive on their own.\n\n## Remove\n\n\`\`\`sh\nkettle plugin remove lanternfold\n\`\`\`\n`;
// The invented repository's inventory: its test files, its runtime files with the report each is
// read by, and its one held-out code file, the generator, with why.
const INVENTORY = { tests: ['checks/*.test.mjs'], runtime: [{ glob: 'lib/*.mjs', report: 'lcov', runner: 'node --test' }, { glob: 'lib/*.sh', report: null, runner: 'sh' }], outside: [{ glob: 'scripts/*.mjs', reason: 'the invented generator, read by its own --check' }] };
const SCORECARD = `name: Scorecard\non:\n  push:\n    branches: [main]\n  branch_protection_rule:\npermissions: {}\njobs:\n  scorecard:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n      security-events: write\n    steps:\n      - uses: ossf/scorecard-action@${SHA}\n      - uses: github/codeql-action/upload-sarif@${SHA}\n      - uses: dazzer-io/.github/scorecard-gate@${SHA}\n`;
const INSTALL = `<!-- generated: install -->\n\`\`\`sh\n${QUICK}\`\`\`\n<!-- /generated: install -->\n`;
// Every per-tool file and the README's install section, written from source/manifest.json's one
// version by an invented generator whose --check names each file that differs.
const SOURCE = { version: '1.0.0', files: {
  '.claude-plugin/marketplace.json': '{"name": "lanternfold"}\n',
  'plugins/lanternfold/.claude-plugin/plugin.json': '{"name": "lanternfold", "version": "{version}"}\n',
  'plugins/lanternfold/hooks/hooks.json': '{"hooks": {}}\n',
  'docs/install/kettle.md': GUIDE,
  'README.md': INSTALL,
} };
const GENERATOR = String.raw`import { existsSync, readFileSync } from 'node:fs';

const source = JSON.parse(readFileSync('source/manifest.json', 'utf8'));
const SECTION = /<!-- generated: install -->[\s\S]*?<!-- \/generated: install -->\n/;
let differs = 0;
for (const [f, text] of Object.entries(source.files)) {
  const now = existsSync(f) ? readFileSync(f, 'utf8') : null;
  if ((f === 'README.md' ? now?.match(SECTION)?.[0] : now) !== text.replaceAll('{version}', source.version)) {
    console.log(f + ' differs from what the generator writes');
    differs = 1;
  }
}
if (!process.argv.includes('--check')) throw new Error('this invented generator only checks');
process.exitCode = differs;
`;

// An invented plugin repository that meets every file item on for a plugin.
function plugin() {
  const root = mkdtempSync(join(tmpdir(), 'checklist-'));
  spawnSync('git', ['init', '-q'], { cwd: root });
  const files = {
    'README.md': `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="${HOME}logo-dark.svg">\n  <img src="${HOME}logo-light.svg" alt="Lanternfold">\n</picture>\n\n# Lanternfold\n\n[![CI](${BADGE})](https://github.com/lanternfold/lanternfold/actions/workflows/ci.yml)\n\nLanternfold keeps a shared list of the tea your team has tried.\n\n## Why\n\nNobody remembers which tea they liked.\n\n## An example\n\n\`\`\`text\nsencha    tried by 3, liked by 2\n\`\`\`\n\n## Quick start\n\n${INSTALL}\n## Learn more\n\nSee [the guide](docs/install/kettle.md).\n`,
    LICENSE: 'MIT License\n\nCopyright (c) 2026 Lanternfold\n',
    'AGENTS.md': '# Working here\n\nRun the tests with npm test. Decisions live in [docs/decisions/](docs/decisions/).\n',
    'CLAUDE.md': '@AGENTS.md\n',
    '.github/CODEOWNERS': '* @lanternfold-keeper\n',
    '.github/dependabot.yml': 'version: 2\nupdates:\n  - package-ecosystem: github-actions\n    directory: /\n    schedule:\n      interval: weekly\n    cooldown:\n      default-days: 7\n    groups:\n      actions:\n        patterns: ["*"]\n',
    '.github/checklist-inventory.json': `${JSON.stringify(INVENTORY, null, 2)}\n`,
    '.github/workflows/scorecard.yml': SCORECARD,
    '.github/workflows/checklist.yml': wired(),
    '.github/workflows/ci.yml': `name: CI\non:\n  pull_request:\npermissions: {}\njobs:\n  test:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n    steps:\n      - uses: actions/checkout@${SHA}\n      - uses: github/codeql-action/init@${SHA}\n      - uses: dazzer-io/.github/leak-check@${SHA}\n      - run: echo hello\n      - run: node scripts/generate.mjs --check\n`,
    ...Object.fromEntries(Object.entries(SOURCE.files).filter(([f]) => f !== 'README.md').map(([f, text]) => [f, text.replaceAll('{version}', SOURCE.version)])),
    'source/manifest.json': `${JSON.stringify(SOURCE, null, 2)}\n`,
    'scripts/generate.mjs': GENERATOR,
    'tools.manifest.json': `${JSON.stringify(TOOLS, null, 2)}\n`,
    'docs/decisions/0001-one-list.md': '# One list\n\n## Context and Problem Statement\n\nEach person kept a list.\n\n## Considered Options\n\n- One list\n- A list each\n\n## Decision Outcome\n\nOne list.\n',
  };
  for (const [f, t] of Object.entries(files)) write(root, f, t);
  return root;
}

// The same invented repository as an organisation's home: no plugin, a profile and the defaults.
function orgHome() {
  const root = plugin();
  rmSync(join(root, 'plugins'), { recursive: true });
  rmSync(join(root, '.claude-plugin'), { recursive: true });
  const files = {
    'profile/README.md': `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="${HOME}logo-dark.svg">\n  <img src="${HOME}logo-light.svg" alt="Lanternfold">\n</picture>\n\nTea, remembered. See [the site](https://example.com) and [SECURITY.md](https://example.com/SECURITY.md).\n`,
    'SECURITY.md': '# Security\n\nWrite to keeper@example.com. We answer within 5 business days and follow coordinated disclosure.\n',
    'CONTRIBUTING.md': '# Contributing\n\nIssues are welcome.\n',
    '.github/pull_request_template.md': '## What this changes\n',
    '.github/ISSUE_TEMPLATE/bug.yml': 'name: Bug\ndescription: Something broke.\nbody: []\n',
    '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\ncontact_links:\n  - name: Security\n    url: https://example.com/SECURITY.md\n    about: Report privately.\n  - name: Questions\n    url: https://example.com\n    about: Ask here.\n',
  };
  for (const [f, t] of Object.entries(files)) write(root, f, t);
  return root;
}

for (const [kind, make] of [['plugin', plugin], ['org-home', orgHome]]) test(`an invented ${kind} repository that meets every on item passes, every on item read`, (t) => {
  const root = make();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { code, out } = run(root);
  assert.match(out, new RegExp(`reading .* as ${kind}\\n`), `the repository was not read as ${kind}:\n${out}`);
  const m = /checklist: (\d+) of (\d+)/.exec(out);
  assert.ok(m && m[1] === m[2] && Number(m[2]) > 0, `the clean repository did not pass every on item:\n${out}`);
  assert.equal(code, 0, `the clean repository was refused:\n${out}`);
  assert.doesNotMatch(out, /no reader is named/, `an on item has no reader:\n${out}`);
});

test('a lock file in history holding npm\'s GitHub ssh address passes SP2, as the same file does at HEAD; a work list beside it still fails', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const npmLine = ['git+ssh://git', 'github.com/lanternfold/kettle.git'].join('@');
  write(root, 'old/package-lock.json', `${JSON.stringify({ packages: { 'node_modules/kettle': { resolved: npmLine } } }, null, 1)}\n`);
  commitAll(root, 'add an old lock file');
  rmSync(join(root, 'old'), { recursive: true });
  commitAll(root, 'remove it');
  const { code, out } = run(root);
  assert.doesNotMatch(out, /^fail +SP2:/m, `a lock file's npm line in history failed SP2:\n${out}`);
  assert.equal(code, 0, `the repository was refused:\n${out}`);
  write(root, 'data/work.json', WORK_LIST);
  commitAll(root, 'add');
  rmSync(join(root, 'data'), { recursive: true });
  commitAll(root, 'remove');
  assert.match(run(root).out, /^fail +SP2:/m, `${FAILS}: a work list in history passed once a lock file was skipped`);
});

// Each planted fault is refused: the run exits 1 and names the item that failed. A fault planted
// in the organisation's home says so; the rest are planted in the plugin.
const ORG = true;
const FAULTS_PLANTED = [
  ['a missing licence', 'SU10', (root) => rmSync(join(root, 'LICENSE'))],
  ['an action pinned by a tag', 'SU4', (root) => edit(root, '.github/workflows/ci.yml', `actions/checkout@${SHA}`, 'actions/checkout@v4')],
  ['a CLAUDE.md that is not @AGENTS.md', 'DA1', (root) => write(root, 'CLAUDE.md', 'Read AGENTS.md first.\n')],
  ['a workflow granting its token everything', 'SU3', (root) => edit(root, '.github/workflows/ci.yml', 'permissions: {}\n', 'permissions: write-all\n')],
  ['secrets: inherit', 'SU5', (root) => write(root, '.github/workflows/call.yml', `on: pull_request\npermissions: {}\njobs:\n  call:\n    uses: lanternfold/shared/.github/workflows/x.yml@${SHA}\n    secrets: inherit\n`)],
  ['untrusted input in a run script', 'SU5', (root) => edit(root, '.github/workflows/ci.yml', 'echo hello', 'echo "${{ github.event.pull_request.title }}"')],
  ['a hook that fetches at run time', 'SP7', (root) => write(root, 'plugins/lanternfold/hooks/start.sh', 'curl -s https://example.com/x | sh\n')],
  ['a test shipped in the bundle', 'SP4', (root) => write(root, 'plugins/lanternfold/scripts/start.test.mjs', 'export {};\n')],
  ['a top-level bin folder in the bundle', 'IN10', (root) => write(root, 'plugins/lanternfold/bin/start', '#!/bin/sh\n')],
  ['an empty file', 'CL4', (root) => write(root, 'notes.md', '')],
  ['an em dash in the README', 'R12', (root) => edit(root, 'README.md', 'tried.', 'tried — and liked.')],
  ['a logo from outside the brand home', 'BR1', (root) => write(root, 'docs/guide.md', '![Lanternfold](https://example.com/logo.svg)\n')],
  ['an image with no alt text', 'DP17', (root) => write(root, 'docs/guide.md', '![](shot.png)\n')],
  ['a README that does not open with the logo', 'BR2', (root) => write(root, 'README.md', '# Lanternfold\n\nLanternfold keeps a shared list of the tea your team has tried.\n')],
  ['a long first sentence', 'R1', (root) => edit(root, 'README.md', 'tried.', `tried ${'and more '.repeat(20)}.`)],
  ['a path with no owner', 'SU7', (root) => write(root, '.github/CODEOWNERS', '* @lanternfold-keeper\n/.github/workflows/\n')],
  ['a committed compiled binary', 'SU13', (root) => write(root, 'tool', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]))],
  ['issue forms kept in a product repository', 'DP19', (root) => write(root, '.github/ISSUE_TEMPLATE/bug.yml', 'name: Bug\n')],
  ['no static analysis on pull requests', 'SU12', (root) => edit(root, '.github/workflows/ci.yml', `      - uses: github/codeql-action/init@${SHA}\n`, '')],
  ['a scanner named only in a comment', 'SU12', (root) => edit(root, '.github/workflows/ci.yml', `      - uses: github/codeql-action/init@${SHA}\n`, '      # semgrep scan runs elsewhere\n')],
  ['a job on a self-hosted machine', 'SU6', (root) => edit(root, '.github/workflows/ci.yml', 'runs-on: ubuntu-latest', 'runs-on: [self-hosted, linux]')],
  ['an AGENTS.md of 200 lines', 'DA2', (root) => write(root, 'AGENTS.md', 'Run npm test.\n'.repeat(200))],
  ['a README with no picture in its first 50 lines', 'R2', (root) => write(root, 'README.md', `# Lanternfold\n\nLanternfold keeps a shared list of the tea your team has tried.\n${'\n'.repeat(55)}![Lanternfold tea list](${HOME}shot.png)\n`)],
  ['a heading that starts with an emoji', 'R12', (root) => edit(root, 'README.md', '# Lanternfold', '# \u{1F375} Lanternfold')],
  ['a marketing word in the README', 'R12', (root) => edit(root, 'README.md', 'tried.', 'tried, seamlessly.')],
  ['a workflow on pull_request_target', 'SU5', (root) => edit(root, '.github/workflows/ci.yml', '  pull_request:\n', '  pull_request:\n  pull_request_target:\n')],
  ['Dependabot updates with no cooldown', 'SU4', (root) => edit(root, '.github/dependabot.yml', '    cooldown:\n      default-days: 7\n', '')],
  ['another workflow called at @main', 'SU4', (root) => write(root, '.github/workflows/call.yml', 'on: pull_request\npermissions: {}\njobs:\n  call:\n    uses: lanternfold/shared/.github/workflows/x.yml@main\n')],
  ['a security policy with no timeline', 'SU1', (root) => write(root, 'SECURITY.md', '# Security\n\nWrite to keeper@example.com; we follow coordinated disclosure.\n'), ORG],
  ['a profile with no logo pair', 'OR3', (root) => edit(root, 'profile/README.md', 'prefers-color-scheme: dark', 'min-width: 600px'), ORG],
  ['no contributing guide', 'OR5', (root) => rmSync(join(root, 'CONTRIBUTING.md')), ORG],
  ['blank issues left on in the home', 'DP19', (root) => edit(root, '.github/ISSUE_TEMPLATE/config.yml', 'blank_issues_enabled: false', 'blank_issues_enabled: true'), ORG],
  ['a work list with member ids', 'SP1', (root) => write(root, 'data/work.json', WORK_LIST)],
  ['an email address that is not reserved', 'SP1', (root) => write(root, 'docs/team.md', `Write to ${ADDRESS}.\n`)],
  ['no leak check on pull requests', 'SP1', (root) => edit(root, '.github/workflows/ci.yml', `      - uses: dazzer-io/.github/leak-check@${SHA}\n`, '')],
  ['a leak check that may fail and pass', 'SP1', (root) => edit(root, '.github/workflows/ci.yml', `leak-check@${SHA}\n`, `leak-check@${SHA}\n        continue-on-error: true\n`)],
  ['a leak check told not to read history', 'SP2', (root) => edit(root, '.github/workflows/ci.yml', `leak-check@${SHA}\n`, `leak-check@${SHA}\n        with:\n          history: false\n`)],
  ['a work list with member ids in history alone', 'SP2', (root) => { write(root, 'data/work.json', WORK_LIST); commitAll(root, 'add'); rmSync(join(root, 'data'), { recursive: true }); commitAll(root, 'remove'); }],
  ['a shallow clone', 'SP2', (root) => { commitAll(root, 'one'); write(root, '.git/shallow', `${git(root, 'rev-parse', 'HEAD').stdout.trim()}\n`); }],
  ['a decision number in a document', 'SP3', (root) => write(root, 'docs/guide.md', 'As D12 says.\n')],
  ['a record number in a document', 'SP3', (root) => write(root, 'docs/guide.md', 'See record 204.\n')],
  ['a commit id in a document', 'SP3', (root) => write(root, 'docs/guide.md', 'Fixed in 3f2a9c1d.\n')],
  ['a home folder in a script', 'SP3', (root) => write(root, 'scripts/start.sh', `cd ${['', 'Users', 'mira', 'work'].join('/')}\n`)],
  ['a folder named by a machinery phrase', 'CL3', (root) => write(root, `${PHRASE.replace(' ', '-')}/kit.mjs`, 'export {};\n')],
  ['a README with no badge', 'R3', (root) => edit(root, 'README.md', `[![CI](${BADGE})`, '[CI')],
  ['a second badge', 'R3', (root) => edit(root, 'README.md', '# Lanternfold\n', `# Lanternfold\n\n![CI again](${BADGE})\n`)],
  ['a badge that reports no live state', 'R3', (root) => edit(root, 'README.md', BADGE, 'https://img.shields.io/badge/licence-MIT-blue.svg')],
  ['no quickstart block', 'R4', (root) => edit(root, 'README.md', '```sh', '```text')],
  ['a quickstart of six commands', 'R4', (root) => edit(root, 'README.md', QUICK, `${QUICK}lanternfold add gyokuro\nlanternfold list\nlanternfold share\n`)],
  ['no example of the output', 'R6', (root) => edit(root, 'README.md', '## An example', '## Tea')],
  ['a machinery phrase in the README', 'R8', (root) => edit(root, 'README.md', 'they liked.', `they liked, says the ${PHRASE}.`)],
  ['a decision number in the README', 'R8', (root) => edit(root, 'README.md', 'they liked.', 'they liked, as D12 says.')],
  ['a mechanism word in the README\'s first 30 lines', 'R9', (root) => edit(root, 'README.md', 'they liked.', 'they liked, so a hook writes it down.')],
  ['a section that goes back', 'R10', (root) => edit(root, 'README.md', '## Learn more', '## What it keeps')],
  ['a heading that fits no part', 'R10', (root) => edit(root, 'README.md', '## Why', '## Tea notes')],
  ['a history section', 'DP13', (root) => edit(root, 'README.md', '## Learn more', '## History')],
  ['front matter in AGENTS.md', 'DA3', (root) => write(root, 'AGENTS.md', '---\nowner: invented\n---\n# Working here\n')],
  ['a machinery phrase in AGENTS.md', 'DA3', (root) => edit(root, 'AGENTS.md', 'npm test.', `npm test; the ${PHRASE} reads them.`)],
  ['a second product noun in a skill copy', 'BR3', (root) => write(root, 'plugins/lanternfold/skills/tea/SKILL.md', `---\ndescription: The entrance to a ${VARIANT}.\n---\n`)],
  ['a per-tool file the generator does not write', 'CL1', (root) => write(root, 'plugins/lanternfold/hooks/cursor.json', '{"hooks": {}}\n')],
  ['a README install section the generator does not write', 'CL1', (root) => edit(root, 'scripts/generate.mjs', "f === 'README.md' ? now?.match(SECTION)?.[0] : now", "f === 'README.md' ? text : now")],
  ['a README with no generated install section', 'CL1', (root) => edit(root, 'README.md', '<!-- generated: install -->\n', '')],
  ['no generator check on pull requests', 'CL1', (root) => edit(root, '.github/workflows/ci.yml', '      - run: node scripts/generate.mjs --check\n', '')],
  ['a version written by hand outside its source', 'CL2', (root) => write(root, 'docs/about.md', 'Lanternfold 1.0.0 keeps the list.\n')],
  ['a tool with no guide', 'DP14', (root) => rmSync(join(root, 'docs/install/kettle.md'))],
  ['a guide with no Remove section', 'DP14', (root) => edit(root, 'docs/install/kettle.md', '## Remove', '## Uninstalling')],
  ['a guide holding another tool\'s command', 'DP14', (root) => { write(root, 'tools.manifest.json', JSON.stringify({ ...TOOLS, tools: [...TOOLS.tools, { id: 'teapot', installReminders: { steps: [{ kind: 'run', command: 'teapot add lanternfold' }] } }] })); write(root, 'docs/install/teapot.md', GUIDE.replace(KETTLE, 'teapot add lanternfold')); edit(root, 'docs/install/kettle.md', 'kettle plugin remove', 'teapot add lanternfold\nkettle plugin remove'); }],
  ['two MCP addresses', 'DP15', (root) => { write(root, 'docs/connect.md', 'Add `https://one.example.com/mcp`.\n'); write(root, 'plugins/lanternfold/.mcp.json', '{"lanternfold": {"url": "https://two.example.com/mcp"}}\n'); }],
  ['two versions in the manifests', 'DP15', (root) => write(root, 'plugins/lanternfold/plugin.json', '{"name": "lanternfold", "version": "0.9.0"}\n')],
  ['a README link into docs/ that resolves to nothing', 'DP15', (root) => edit(root, 'README.md', 'docs/install/kettle.md', 'docs/install/missing.md')],
  ['a decision record with no Considered Options', 'DA4', (root) => edit(root, 'docs/decisions/0001-one-list.md', '## Considered Options', '## Options')],
  ['two decision records with one number', 'DA4', (root) => write(root, 'docs/decisions/0001-a-list-each.md', readFileSync(join(root, 'docs/decisions/0001-one-list.md'), 'utf8'))],
  ['a test file outside the inventory', 'CL5', (root) => write(root, 'lib/tea.test.mjs', 'export {};\n')],
  ['a test file no runner reported', 'CL5', (root) => { write(root, 'checks/tea.test.mjs', 'export {};\n'); return ['--reports', reportsFor(root, {})]; }],
  ['no inventory', 'CL5', (root) => rmSync(join(root, '.github/checklist-inventory.json'))],
  ['a code file on neither list', 'CL6', (root) => write(root, 'tools/brew.py', 'print(1)\n')],
  ['a runtime file no report covers', 'CL6', (root) => write(root, 'lib/tea.mjs', 'export const tea = 1;\n')],
  ['a code file held out with no reason', 'CL6', (root) => write(root, '.github/checklist-inventory.json', JSON.stringify({ ...INVENTORY, outside: [{ glob: 'scripts/*.mjs' }] }))],
  ['no Scorecard workflow', 'SU15', (root) => rmSync(join(root, '.github/workflows/scorecard.yml'))],
  ['a Scorecard gate that may fail and pass', 'SU15', (root) => edit(root, '.github/workflows/scorecard.yml', `scorecard-gate@${SHA}\n`, `scorecard-gate@${SHA}\n        continue-on-error: true\n`)],
  ['a Scorecard gate before the SARIF upload', 'SU15', (root) => edit(root, '.github/workflows/scorecard.yml', `      - uses: github/codeql-action/upload-sarif@${SHA}\n`, '')],
  ['no Scorecard on branch protection changes', 'SU15', (root) => edit(root, '.github/workflows/scorecard.yml', '  branch_protection_rule:\n', '')],
  ['an AGENTS.md that does not point at the decisions', 'DA4', (root) => write(root, 'AGENTS.md', '# Working here\n\nRun the tests with npm test.\n')],
  ['a guide whose install step differs from the manifest', 'IN3', (root) => edit(root, 'docs/install/kettle.md', `${KETTLE}\n`, 'kettle plugins add lanternfold\n')],
  ['a connection that adds a second step', 'IN3', (root) => write(root, 'tools.manifest.json', JSON.stringify({ ...TOOLS, installConnection: { byTool: { kettle: { kind: 'run', command: 'kettle mcp add lanternfold https://example.com/mcp' } } } }))],
  ['a typed alternative of two steps', 'IN3', (root) => write(root, 'tools.manifest.json', JSON.stringify({ ...TOOLS, tools: [{ ...TOOLS.tools[0], installReminders: { ...TOOLS.tools[0].installReminders, alternative: { steps: [{ kind: 'run', command: 'kettle fetch lanternfold' }, { kind: 'run', command: 'kettle add lanternfold' }] } } }] }))],
  ['a tool with no route', 'IN3', (root) => write(root, 'tools.manifest.json', JSON.stringify({ tools: [{ id: 'kettle' }] }))],
  ['an Update section that does not say how updates arrive', 'IN5', (root) => edit(root, 'docs/install/kettle.md', 'Updates arrive on their own.', 'Updates are good.')],
  ['updates that do not arrive on their own, with no action', 'IN5', (root) => edit(root, 'docs/install/kettle.md', 'Updates arrive on their own.', 'Updates do not arrive on their own.')],
  ['a guide that copies a file by hand', 'IN6', (root) => edit(root, 'docs/install/kettle.md', `${KETTLE}\n`, `${KETTLE}\ncp lanternfold.md ~/.kettle/lanternfold.md\n`)],
  ['a README that asks to copy a file', 'IN6', (root) => edit(root, 'README.md', 'See [the guide]', 'Copy the settings file by hand. See [the guide]')],
];
for (const [what, id, plant, org] of FAULTS_PLANTED) {
  test(`${what} is refused (${id})`, (t) => {
    const root = org ? orgHome() : plugin();
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const extra = plant(root);
    const { code, out } = run(root, ...(KEYED.includes(id) ? ['--keyed'] : []), ...(Array.isArray(extra) ? extra : []));
    assert.equal(code, 1, `${FAILS}: ${what} exited ${code}\n${out}`);
    assert.match(out, new RegExp(`^fail +${id}:`, 'm'), `${FAILS}: ${what} did not fail ${id}\n${out}`);
    assert.match(out, new RegExp(`Checklist::.*\\b${id}\\b`), `${FAILS}: the error line does not name ${id}\n${out}`);
  });
}

// Every reader an on item names is seen failing: a new reader with no planted fault fails here.
test('every reader named by an on file item has a planted fault that it refuses', () => {
  const planted = new Set(FAULTS_PLANTED.map(([, id]) => id));
  const unseen = JSON.parse(readFileSync(ITEMS, 'utf8')).filter((i) => i.state === 'on' && i.reader.startsWith('file:') && !planted.has(i.id)).map((i) => `${i.id} (${i.reader})`);
  assert.deepEqual(unseen, [], `${FAILS}: these on readers are never seen failing: ${unseen.join(', ')}`);
});

test('a heading that fits no part is refused in those words, and a long README is noted, never failed', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  edit(root, 'README.md', '## Why', '## Tea notes');
  assert.match(run(root).out, /^ +README\.md:\d+ "Tea notes" fits no part/m, `${FAILS}: the heading is not refused as fitting no part`);
  edit(root, 'README.md', '## Tea notes', '## Why');
  edit(root, 'README.md', 'See [the guide](docs/install/kettle.md).\n', 'See [the guide](docs/install/kettle.md).\n'.repeat(140));
  const { code, out } = run(root);
  assert.match(out, /^pass +DP13: .*\n +note: README\.md runs \d+ lines, longer than its peers' 150$/m, `the long README is not noted under DP13:\n${out}`);
  assert.equal(code, 0, `a long README failed the run:\n${out}`);
});

test('the organisation\'s own CodeQL scan may be called at @main, as items.json allows', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, '.github/workflows/codeql.yml', 'on: pull_request\npermissions: {}\njobs:\n  codeql:\n    uses: dazzer-io/.github/.github/workflows/codeql.yml@main\n    permissions:\n      contents: read\n');
  const { code, out } = run(root);
  assert.match(out, /^pass +SU4:/m, `the allowed call at @main was refused:\n${out}`);
  assert.equal(code, 0, `the allowed call at @main was refused:\n${out}`);
});

test('an item is switched in items.json: later lets a fault through, on refuses it, and an on item with no reader fails', (t) => {
  const root = plugin();
  const dir = mkdtempSync(join(tmpdir(), 'checklist-items-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); });
  write(root, 'plugins/lanternfold/tests/fixtures/sample.json', '{}\n');
  const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
  const at = (state, extra = {}) => {
    const file = join(dir, `${state}.json`);
    writeFileSync(file, JSON.stringify(items.map((i) => (i.id === 'SP4' ? { ...i, state, reason: 'invented reason', ...extra } : i))));
    return run(root, '--items', file);
  };
  const later = at('later');
  assert.equal(later.code, 0, `an item marked later still refused:\n${later.out}`);
  assert.match(later.out, /^later +SP4: invented reason$/m, `the later item is not printed with its reason:\n${later.out}`);
  const on = at('on');
  assert.equal(on.code, 1, `${FAILS}: SP4 set on and failing exited ${on.code}\n${on.out}`);
  assert.match(on.out, /^fail +SP4:/m, `${FAILS}: SP4 set on did not fail\n${on.out}`);
  const unread = at('on', { reader: 'file:invented-reader' });
  assert.equal(unread.code, 1, `${FAILS}: an on item with no reader exited ${unread.code}\n${unread.out}`);
  assert.match(unread.out, /no reader is named invented-reader/, `${FAILS}: an on item with no reader passed silently\n${unread.out}`);
});

test('items.json holds all 83 items, each with a unique id and valid fields', () => {
  const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
  assert.equal(items.length, 83, `items.json holds ${items.length} items, not 83`);
  const ids = items.map((i) => i.id);
  assert.equal(new Set(ids).size, 83, `items.json repeats an id: ${ids.filter((id, n) => ids.indexOf(id) !== n).join(', ')}`);
  const sections = {};
  for (const id of ids) { const s = /^[A-Z]+/.exec(id)?.[0]; sections[s] = (sections[s] ?? 0) + 1; }
  assert.deepEqual(sections, { SP: 7, CL: 6, R: 12, DP: 7, DA: 7, BR: 11, IN: 10, SU: 16, OR: 7 }, 'items.json does not hold every section in full');
  const bad = [];
  for (const i of items) {
    if (!/^(SP|CL|R|DP|DA|BR|IN|SU|OR)\d+$/.test(i.id)) bad.push(`${i.id}: id`);
    if (typeof i.rule !== 'string' || !/^[A-Z.].*\.$/.test(i.rule) || i.rule.includes('\n')) bad.push(`${i.id}: rule is not one sentence`);
    if (!/^(file:[a-z][a-z-]*|live|judgment)$/.test(i.reader)) bad.push(`${i.id}: reader ${i.reader}`);
    if (i.repos !== 'all' && !(Array.isArray(i.repos) && i.repos.length && i.repos.every((k) => k === 'plugin' || k === 'org-home'))) bad.push(`${i.id}: repos ${JSON.stringify(i.repos)}`);
    if (!['on', 'off', 'later'].includes(i.state)) bad.push(`${i.id}: state ${i.state}`);
    if (i.allowAtMain !== undefined && !(Array.isArray(i.allowAtMain) && i.allowAtMain.every((w) => typeof w === 'string' && !w.includes('@')))) bad.push(`${i.id}: allowAtMain is not a list of workflows`);
    if (i.state !== 'on' && !(typeof i.reason === 'string' && i.reason.trim() && !i.reason.includes('\n'))) bad.push(`${i.id}: ${i.state} with no one-line reason`);
  }
  assert.deepEqual(bad, [], `items.json holds invalid items:\n${bad.join('\n')}`);
  const optional = ['DA7', 'BR7', 'BR8', 'BR11', 'IN9', 'SU16', 'OR6'];
  assert.deepEqual(items.filter((i) => optional.includes(i.id) && i.state !== 'later').map((i) => i.id), [], 'an optional item is not later');
  assert.deepEqual(items.filter((i) => i.reader === 'judgment').map((i) => i.id), ['R5', 'R7', 'R11', 'IN4'], 'the judgment items are not R5, R7, R11 and IN4');
});

// CL5 and CL6 read the reports this very run is writing, so here, with no report handed over, CL5
// fails as unknown and CL6 may fail only for want of one; every other on item passes. decide-tests
// hands the checklist the finished reports after the tests. CL3, R8 and DA3 are read by the keyed
// run alone, which the tests are handed no key for, so here they pass on a keyed result of success.
test('this repository passes every on item for the organisation home, CL5 and CL6 lacking only the runners\' reports', () => {
  const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
  const want = items.filter((i) => i.state === 'on' && i.reader.startsWith('file:') && (i.repos === 'all' || i.repos.includes('org-home'))).length;
  const { out } = spawnRun({ ...withoutKey(), GITHUB_WORKFLOW_REF: 'dazzer-io/.github/.github/workflows/decide-tests.yml@refs/heads/main', GITHUB_JOB: 'decide-tests' }, ROOT, ['--keyed-result', 'success', '--keyed-states', PASSED]);
  assert.doesNotMatch(out, /^unknown /m, `an item reads unknown:\n${out}`);
  assert.deepEqual([...out.matchAll(/^pass +(\w+): read by the keyed run/gm)].map((m) => m[1]), KEYED, `the full run does not pass CL3, R8 and DA3 on the keyed run's success:\n${out}`);
  assert.match(out, /reading .* as org-home\n/, `this repository was not read as the organisation home:\n${out}`);
  const failing = [...out.matchAll(/^fail +(\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(failing.filter((id) => id !== 'CL5' && id !== 'CL6'), [], `${FAILS}: this repository fails an on item:\n${out}`);
  const lines = (id) => out.split(/\n(?=\S)/).filter((b) => new RegExp(`^fail +${id}:`).test(b)).flatMap((b) => b.split('\n').slice(1));
  assert.deepEqual(lines('CL5').filter((l) => !/ran is unknown, and an unknown is never a pass: no runner report was read/.test(l)), [], `${FAILS}: CL5 fails for more than a missing report:\n${out}`);
  assert.deepEqual(lines('CL6').filter((l) => !/ is at zero: no line of it is covered | note: /.test(l)), [], `${FAILS}: CL6 fails for more than a missing report, so the inventory misses a file:\n${out}`);
  // An item whose file this repository does not hold reads n/a and leaves the count.
  const inapplicable = [...out.matchAll(/^n\/a +(\w+): \S+ is absent, so the rule has nothing to apply to$/gm)].length;
  const on = want - inapplicable;
  assert.match(out, new RegExp(`^checklist: ${on - failing.length} of ${on}$`, 'm'), `this repository's count is not ${on - failing.length} of ${on}:\n${out}`);
  const bare = spawnRun(withoutKey(), ROOT, ['--keyed']);
  assert.equal(bare.code, 1, `${FAILS}: the keyed run passed with no key:\n${bare.out}`);
  assert.match(bare.out, /no key/, `the keyed run with no key does not say there is no key:\n${bare.out}`);
});

// R8 holds no plain word: the phrases are keyed, read under LEAK_CHECK_KEY in the keyed run, and a
// finding is named by its hash. With no key the keyed run stops red, as the leak check does.
test('R8 reads the keyed machinery phrases: a planted phrase fails by hash, a clean README passes, no key fails', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
  assert.equal(items.find((i) => i.id === 'R8').words, undefined, 'R8 publishes a plain word list of the phrases it keeps out');
  assert.match(run(root, '--keyed').out, /^pass +R8:/m, 'a clean README does not pass R8');
  const bare = spawnRun(withoutKey(), root, ['--names', NAMES, '--keyed']);
  assert.equal(bare.code, 1, `${FAILS}: the keyed run passed with no key:\n${bare.out}`);
  assert.match(bare.out, /::error title=Checklist::no key/, `the keyed run with no key does not stop red saying there is no key:\n${bare.out}`);
  assert.doesNotMatch(bare.out, /^pass +R8:/m, `R8 passes with no key:\n${bare.out}`);
  edit(root, 'README.md', 'they liked.', `they liked, says the ${PHRASE}.`);
  const planted = run(root, '--keyed');
  assert.match(planted.out, /^fail +R8: [^\n]*\n +README\.md:\d+ names a machinery phrase \(hash [0-9a-f]{64}\)/m, `${FAILS}: a planted phrase is not refused by file, line and hash:\n${planted.out}`);
  assert.doesNotMatch(planted.out, /quiet/i, `R8 printed the phrase it found:\n${planted.out}`);
  const wrong = spawnRun({ ...process.env, LEAK_CHECK_KEY: 'a-guessed-key-that-is-not-the-key' }, root, ['--names', NAMES, '--keyed']);
  assert.match(wrong.out, /^fail +R8:[^\n]*\n +[^\n]*the key does not match the list/m, `${FAILS}: R8 read the list under a wrong key:\n${wrong.out}`);
});

// R8 reads a README every repository must have: with none, it fails as unknown, never a pass. DA3
// reads what an AGENTS.md carries: with none, it has nothing to apply to, and reads n/a, saying so,
// counted neither as on nor as a pass.
test('R8 fails as unknown with no README.md, and DA3 reads not applicable, never pass, with no AGENTS.md', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, 'AGENTS.md'));
  const none = run(root, '--keyed');
  assert.match(none.out, /^n\/a +DA3: AGENTS\.md is absent, so the rule has nothing to apply to$/m, `DA3 does not read not applicable with no AGENTS.md:\n${none.out}`);
  assert.doesNotMatch(none.out, /^(pass|fail|unknown) +DA3/m, `DA3 is read as more than not applicable with no AGENTS.md:\n${none.out}`);
  assert.match(none.out, /^checklist: 2 of 2$/m, `DA3 with no AGENTS.md is counted:\n${none.out}`);
  assert.equal(none.code, 0, `a repository with no AGENTS.md failed the keyed run:\n${none.out}`);
  rmSync(join(root, 'README.md'));
  const { code, out } = run(root, '--keyed');
  assert.match(out, /^fail +R8: [^\n]*\n +README\.md is absent, so there is nothing to read: unknown, and an unknown is never a pass$/m, `${FAILS}: R8 does not fail as unknown with no README.md:\n${out}`);
  assert.equal(code, 1, `${FAILS}: an unknown R8 passed the run:\n${out}`);
});

// DA1 and DA2 read CLAUDE.md and AGENTS.md: with neither, their rules have nothing to apply to, and
// they read n/a, never pass. A second agent instruction file still fails DA1 with no CLAUDE.md.
test('DA1 and DA2 read not applicable, never pass, with no CLAUDE.md or AGENTS.md', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, 'CLAUDE.md'));
  rmSync(join(root, 'AGENTS.md'));
  const { out } = run(root);
  assert.match(out, /^n\/a +DA1: CLAUDE\.md is absent, so the rule has nothing to apply to$/m, `DA1 does not read not applicable with no CLAUDE.md:\n${out}`);
  assert.match(out, /^n\/a +DA2: AGENTS\.md is absent, so the rule has nothing to apply to$/m, `DA2 does not read not applicable with no AGENTS.md:\n${out}`);
  assert.doesNotMatch(out, /^(pass|fail|unknown) +DA[12]\b/m, `DA1 or DA2 is read as more than not applicable:\n${out}`);
  write(root, '.github/copilot-instructions.md', '# Working here\n');
  const second = run(root);
  assert.match(second.out, /^fail +DA1: [^\n]*\n +\.github\/copilot-instructions\.md is a second agent instruction file/m, `${FAILS}: a second agent instruction file passes DA1 with no CLAUDE.md:\n${second.out}`);
});

// R9, R10, DP13, DP15 and IN6 read the README every repository must have: with none, each fails as
// unknown, never a pass.
test('the README readers fail as unknown, never pass, with no README.md', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, 'README.md'));
  const { code, out } = run(root);
  for (const id of ['R9', 'R10', 'DP13', 'DP15', 'IN6']) assert.match(out, new RegExp(`^fail +${id}: [^\\n]*\\n +README\\.md is absent, so there is nothing to read: unknown, and an unknown is never a pass$`, 'm'), `${FAILS}: ${id} does not fail as unknown with no README.md:\n${out}`);
  assert.equal(code, 1, `${FAILS}: a repository with no README.md passed:\n${out}`);
});

// With no runner report read at all, whether each test file ran is unknown, and an unknown fails,
// naming why; a test file outside the inventory fails too.
test('CL5 fails as unknown when no test report was read', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, 'checks/tea.test.mjs', 'export {};\n');
  const { code, out } = run(root);
  assert.match(out, /^fail +CL5: [^\n]*\n +whether 1 test file\(s\) ran is unknown, and an unknown is never a pass: no runner report was read: --reports was not given$/m, `${FAILS}: CL5 does not fail as unknown with no report:\n${out}`);
  assert.equal(code, 1, `${FAILS}: an unknown CL5 passed the run:\n${out}`);
  write(root, 'lib/tea.test.mjs', 'export {};\n');
  assert.match(run(root).out, /^fail +CL5:[^]*?lib\/tea\.test\.mjs is a test file outside/m, `${FAILS}: with no report a test file outside the inventory passes CL5`);
});

// A tracked path, a waiting id and the error list are printed escaped as the leak check prints data
// (% as %25, a line break as %0A, a leading colon as %3A), so nothing the checked repository names
// can start a workflow command line of its own, even once the runner trims a line's spaces.
test('a path holding a line break is printed escaped, never as a line of its own', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, 'tools/brew\n::warning title=planted::x.py', 'print(1)\n');
  const { out } = run(root);
  assert.doesNotMatch(out, /^::warning title=planted/m, `a path printed a workflow command line of its own:\n${out}`);
  assert.match(out, /tools\/brew%0A%3A%3Awarning title=planted%3A%3Ax\.py is a code file on neither/, `the path is not printed escaped:\n${out}`);
});

// The runner trims more than JS's \s before it reads a line (U+0085, the next-line character, too),
// so every :: is escaped, wherever it stands, and no leading character can uncover one.
test('a root file named as a workflow command and a waiting id holding a line break start no command line', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, '::warning title=x::y.py', 'print(1)\n');
  write(root, '\u0085::warning title=z::y.py', 'print(1)\n');
  write(root, '.github/checklist-waiting.json', JSON.stringify([{ id: 'CL4\n::warning title=y::planted', owner: 'the server', reason: 'invented' }]));
  const { code, out } = run(root, '--repo', 'dazzer-io/dazzer-plugin');
  assert.equal(code, 1, `${FAILS}: the planted file and entry passed:\n${out}`);
  // JS's trim() keeps U+0085, so the runner's trim is written out here.
  const commands = out.split('\n').filter((l) => l.replace(/^[\s\u0085]+/, '').startsWith('::'));
  assert.ok(commands.length === 1 && /^::error title=Checklist::\d+ required item\(s\) fail: /.test(commands[0]), `${FAILS}: a name from the checked repository starts a workflow command line:\n${commands.join('\n')}`);
  assert.match(out, /^ +%3A%3Awarning title=x%3A%3Ay\.py is a code file on neither/m, `the root file is not printed with its colons escaped:\n${out}`);
  assert.match(out, /^ +\u0085%3A%3Awarning title=z%3A%3Ay\.py is a code file on neither/m, `the root file behind U+0085 is not printed with its colons escaped:\n${out}`);
  assert.match(commands[0], /CL4%0A%3A%3Awarning title=y%3A%3Aplanted/, `the error list does not carry the waiting id escaped:\n${commands[0]}`);
});

// The reports: an invented plugin whose inventory names its tests and runtime files, read against
// invented JUnit and LCOV reports, each in a folder of its own beneath the reports folder.
const reportsFor = (root, { ran = [], skipped = [], covered = [] }) => {
  const dir = mkdtempSync(join(tmpdir(), 'checklist-reports-'));
  write(dir, 'node/junit.xml', `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n${[
    ...ran.map((f) => `\t<testcase name="runs" classname="test" file="${join(root, f)}"/>`),
    ...skipped.map((f) => `\t<testcase name="skips" classname="test" file="${join(root, f)}">\n\t\t<skipped type="skipped" message="true"/>\n\t</testcase>`),
  ].join('\n')}\n</testsuites>\n`);
  write(dir, 'coverage/lcov.info', covered.map((f) => `TN:\nSF:${f}\nDA:1,1\nLH:1\nLF:1\nend_of_record\n`).join(''));
  return dir;
};
test('CL5 and CL6 read the runners\' reports: a skipped or unreported test and an uncovered runtime file fail, a runner with no coverage reads unknown', (t) => {
  const root = plugin();
  const files = { 'checks/ran.test.mjs': "import '../lib/used.mjs';\n", 'checks/skipped.test.mjs': '// every test skipped\n', 'checks/silent.test.mjs': "// names lib/unused.mjs in words alone\n", 'lib/used.mjs': 'export const a = 1;\n', 'lib/unused.mjs': 'export const b = 2;\n', 'lib/brew.sh': '#!/bin/sh\necho brew\n' };
  for (const [f, text] of Object.entries(files)) write(root, f, text);
  const dirs = [reportsFor(root, { ran: ['checks/ran.test.mjs'], skipped: ['checks/skipped.test.mjs'], covered: ['lib/used.mjs'] })];
  t.after(() => { for (const d of [root, ...dirs]) rmSync(d, { recursive: true, force: true }); });
  const block = (out, state, id) => out.split(/\n(?=\S)/).find((b) => new RegExp(`^${state} +${id}\\b`).test(b)) ?? '';
  const faulty = run(root, '--reports', dirs[0]);
  assert.equal(faulty.code, 1, `${FAILS}: unrun tests and an uncovered file exited ${faulty.code}\n${faulty.out}`);
  const cl5 = block(faulty.out, 'fail', 'CL5');
  assert.match(cl5, /checks\/skipped\.test\.mjs ran no test/, `${FAILS}: a test file whose every test skipped passes CL5\n${faulty.out}`);
  assert.match(cl5, /checks\/silent\.test\.mjs ran no test/, `${FAILS}: a test file no runner reported passes CL5\n${faulty.out}`);
  assert.doesNotMatch(cl5, /ran\.test\.mjs/, `a test file that ran, reported in a folder beneath the reports, fails CL5\n${faulty.out}`);
  const cl6 = block(faulty.out, 'fail', 'CL6');
  assert.match(cl6, /lib\/unused\.mjs is at zero/, `${FAILS}: a runtime file at zero passes CL6 because a test names it\n${faulty.out}`);
  assert.match(cl6, /note: held out: scripts\/\*\.mjs: the invented generator/, `CL6 does not print its held-out glob with its reason\n${faulty.out}`);
  rmSync(join(root, 'checks/skipped.test.mjs'));
  rmSync(join(root, 'checks/silent.test.mjs'));
  rmSync(join(root, 'lib/unused.mjs'));
  const held = run(root, '--reports', dirs[0]);
  assert.match(held.out, /^pass +CL5:/m, `CL5 does not pass when every listed test ran:\n${held.out}`);
  assert.match(held.out, /^unknown +CL6: no coverage report for its runner: lib\/brew\.sh\n +note: held out: scripts/m, `${FAILS}: a file whose runner writes no coverage is called tested, or not named unknown:\n${held.out}`);
  assert.doesNotMatch(held.out, /^pass +CL6/m, `${FAILS}: CL6 passes with a file no coverage report can reach:\n${held.out}`);
  assert.match(held.out, /^checklist: (\d+) of (\d+), 1 unknown$/m, `the count does not set the unknown item apart:\n${held.out}`);
  assert.equal(held.code, 0, `an unknown CL6 declared in the inventory failed the run:\n${held.out}`);
  // report null is a declaration only with the runner that writes no report named; without it, CL6 fails.
  write(root, '.github/checklist-inventory.json', JSON.stringify({ ...INVENTORY, runtime: [INVENTORY.runtime[0], { glob: 'lib/*.sh', report: null }] }));
  const bare = run(root, '--reports', dirs[0]);
  assert.match(block(bare.out, 'fail', 'CL6'), /lib\/brew\.sh has no coverage report, and its runtime entry lib\/\*\.sh names no runner/, `${FAILS}: a runtime file with no coverage report and no runner named reads unknown, not fail:\n${bare.out}`);
  assert.equal(bare.code, 1, `${FAILS}: an undeclared unknown CL6 passed the run:\n${bare.out}`);
});

// CL2 and a record of past runs: a file each of whose lines is a past run, bound to the version it
// tested, carries old versions as history, never as where the version is set. The inventory may
// declare such files under records, each with why, and CL2 then skips them, noting the reason. An
// entry with no reason, or one taking in the version source, a manifest, a file the generator
// writes or a file of a shipped plugin bundle, fails CL2, and while any entry is wrong nothing is
// skipped.
const PAST = 'history/runs.jsonl';
const RECORD = { glob: 'history/*.jsonl', reason: 'each line is a past run of the invented test, bound to the version it tested' };
const pastRun = (root) => write(root, PAST, '{"version":"1.0.0","passed":true}\n');
const declare = (root, records) => write(root, '.github/checklist-inventory.json', JSON.stringify({ ...INVENTORY, records }));
const cl2 = (out) => out.split(/\n(?=\S)/).find((b) => /^\S+ +CL2\b/.test(b)) ?? '';
const carried = /^ +history\/runs\.jsonl:1 carries the version 1\.0\.0/m;

test('a record of past runs the inventory does not declare still fails CL2', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  pastRun(root);
  for (const records of [undefined, [{ glob: 'elsewhere/*.jsonl', reason: 'an invented record of other runs' }]]) {
    if (records) declare(root, records);
    const { code, out } = run(root);
    assert.match(cl2(out), /^fail +CL2:/, `${FAILS}: an undeclared record of past runs passes CL2 (records ${JSON.stringify(records)})\n${out}`);
    assert.match(cl2(out), carried, `${FAILS}: CL2 does not name the undeclared record (records ${JSON.stringify(records)})\n${out}`);
    assert.equal(code, 1, `${FAILS}: an undeclared record of past runs exited ${code}\n${out}`);
  }
});

test('a record of past runs declared with its reason passes CL2, noted with why', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  pastRun(root);
  declare(root, [RECORD]);
  const { code, out } = run(root);
  assert.match(cl2(out), /^pass +CL2:/, `a declared record of past runs fails CL2:\n${out}`);
  assert.match(cl2(out), /^ +note: a record of past runs, not read for the version: history\/\*\.jsonl: each line is a past run of the invented test, bound to the version it tested$/m, `CL2 does not note the declared record with its reason:\n${out}`);
  assert.equal(code, 0, `a declared record of past runs failed the run:\n${out}`);
});

test('the version source, a manifest, a file the generator writes or a shipped file declared a record fails CL2, and nothing is skipped', (t) => {
  const cases = [
    ['source/manifest.json', 'the version source', () => {}],
    ['.claude-plugin/marketplace.json', 'a manifest', () => {}],
    ['notes/released.txt', 'a file scripts/generate.mjs writes', (root) => {
      const source = { ...SOURCE, files: { ...SOURCE.files, 'notes/released.txt': 'Released {version}\n' } };
      write(root, 'source/manifest.json', `${JSON.stringify(source, null, 2)}\n`);
      write(root, 'notes/released.txt', 'Released 1.0.0\n');
    }],
    ['plugins/lanternfold/history.jsonl', 'a file of the shipped plugin bundle plugins/lanternfold/', (root) => write(root, 'plugins/lanternfold/history.jsonl', '{"version":"1.0.0"}\n')],
  ];
  for (const [f, what, plant] of cases) {
    const root = plugin();
    t.after(() => rmSync(root, { recursive: true, force: true }));
    plant(root);
    pastRun(root);
    declare(root, [RECORD, { glob: f, reason: 'an invented reason' }]);
    const { code, out } = run(root);
    assert.match(cl2(out), /^fail +CL2:/, `${FAILS}: ${what} declared a record of past runs passes CL2\n${out}`);
    assert.ok(cl2(out).includes(`declares ${f} a record of past runs, but it takes in ${f}, ${what}, and that is never a record`), `${FAILS}: CL2 does not refuse ${what} declared a record\n${out}`);
    assert.match(cl2(out), carried, `${FAILS}: with ${what} declared a record, the rightly declared record is still skipped\n${out}`);
    assert.equal(code, 1, `${FAILS}: ${what} declared a record exited ${code}\n${out}`);
  }
});

test('a record of past runs declared with no reason fails CL2', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  pastRun(root);
  for (const reason of [undefined, '  ']) {
    declare(root, [{ glob: RECORD.glob, reason }]);
    const { code, out } = run(root);
    assert.match(cl2(out), /^fail +CL2:/, `${FAILS}: a record declared with reason ${JSON.stringify(reason)} passes CL2\n${out}`);
    assert.match(cl2(out), /declares history\/\*\.jsonl a record of past runs with no reason/, `${FAILS}: CL2 does not refuse a record declared with reason ${JSON.stringify(reason)}\n${out}`);
    assert.match(cl2(out), carried, `${FAILS}: a record declared with reason ${JSON.stringify(reason)} is skipped\n${out}`);
    assert.equal(code, 1, `${FAILS}: a record declared with reason ${JSON.stringify(reason)} exited ${code}\n${out}`);
  }
});

test('one wrong records entry, or a records list of the wrong shape, means no record is skipped', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  pastRun(root);
  for (const [records, why] of [
    [[RECORD, { glob: 'old/*.jsonl' }], /declares old\/\*\.jsonl a record of past runs with no reason/],
    [[RECORD, { reason: 'an invented reason with no glob' }], /gives a records list that is not \[\{ glob, reason \}\]/],
    [{ glob: RECORD.glob, reason: RECORD.reason }, /gives a records list that is not \[\{ glob, reason \}\]/],
  ]) {
    declare(root, records);
    const { code, out } = run(root);
    assert.match(cl2(out), /^fail +CL2:/, `${FAILS}: with records ${JSON.stringify(records)} CL2 passes\n${out}`);
    assert.match(cl2(out), why, `${FAILS}: CL2 does not say what is wrong with records ${JSON.stringify(records)}\n${out}`);
    assert.match(cl2(out), carried, `${FAILS}: with records ${JSON.stringify(records)} the rightly declared record is still skipped\n${out}`);
    assert.match(cl2(out), /while a records entry is wrong, no file is skipped as a record of past runs/, `CL2 does not say nothing is skipped (records ${JSON.stringify(records)})\n${out}`);
    assert.equal(code, 1, `${FAILS}: with records ${JSON.stringify(records)} the run exited ${code}\n${out}`);
  }
});

// The six items the server builds are read from its own results, never excused: each stays later,
// waiting on its named result, until a result: reader (one that reads that result and prints
// unknown when it is missing or stale) is written for it. waitsOn names the result alone; which
// job makes it is kept on the private side.
test('the six server items are never on without a result: reader', () => {
  const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
  const bad = ['IN1', 'IN2', 'DA5', 'DA6', 'IN7', 'IN8'].flatMap((id) => {
    const i = items.find((x) => x.id === id) ?? {};
    if (i.state === 'on') return /^result:/.test(i.reader ?? '') ? [] : [`${id} is on, read ${i.reader}, with no result: reader of the server's result`];
    return i.state === 'later' && /\bthe server\b/.test(i.reason ?? '') && JSON.stringify(Object.keys(i.waitsOn ?? {})) === '["result"]' && typeof i.waitsOn.result === 'string' && i.waitsOn.result
      ? [] : [`${id} is not later, waiting on its named result alone, with the server named as its owner`];
  });
  assert.deepEqual(bad, [], `${FAILS}: a server item is excused:\n${bad.join('\n')}`);
});

test('a live item names the scheduled readings, OR7 the supply-chain items, and a judgment item the cold reader', (t) => {
  const root = orgHome();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { out } = run(root);
  assert.match(out, /^live +SP5: read by the organisation's scheduled readings, not by this checklist$/m, `a live item does not name its reading:\n${out}`);
  assert.match(out, /^live +OR7: passes when every supply-chain item passes here$/m, `OR7 does not say what it rests on:\n${out}`);
  assert.match(out, /^judgment +R5: read by a blind cold reader, not by this checklist$/m, `a judgment item does not name its reader:\n${out}`);
});

test('the decide-tests check reads the checklist after the tests, handed their reports, as a refusal', () => {
  const wf = parse(readFileSync(join(ROOT, '.github/workflows/decide-tests.yml'), 'utf8'));
  const steps = wf.jobs?.['decide-tests']?.steps ?? [];
  const at = steps.findIndex((s) => s.uses === './checklist');
  const tests = steps.findIndex((s) => /\bnode --test\b.*\btest\/\*\.test\.mjs\b/.test(s.run ?? ''));
  assert.ok(at !== -1, `${FAILS}: decide-tests runs no ./checklist step: ${JSON.stringify(steps.map((s) => s.uses ?? s.run))}`);
  assert.ok(tests !== -1 && tests < at, `${FAILS}: the checklist runs before the tests, so no report is written yet`);
  assert.ok(steps[at].with?.reports, `${FAILS}: the checklist step is handed no reports`);
  assert.ok(steps[at].if === undefined && steps[at]['continue-on-error'] === undefined, `${FAILS}: the checklist step carries if or continue-on-error`);
  const action = parse(readFileSync(join(ROOT, 'checklist/action.yml'), 'utf8'));
  assert.equal(action.runs?.using, 'composite', 'checklist/action.yml is not a composite action');
  assert.ok(action.runs.steps.some((s) => /run\.mjs/.test(s.run ?? '')), 'checklist/action.yml does not run run.mjs');
});

test('the privacy readers name file and line, in history the commit too, and never print what they found', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  commitAll(root, 'one');
  write(root, 'data/work.json', WORK_LIST);
  commitAll(root, 'add');
  const added = git(root, 'rev-parse', 'HEAD').stdout.trim();
  rmSync(join(root, 'data'), { recursive: true });
  commitAll(root, 'remove');
  write(root, 'docs/team.md', `Write to ${ADDRESS}, or to keeper@example.com.\n`);
  const { code, out } = run(root);
  assert.equal(code, 1, `${FAILS}: personal data passed:\n${out}`);
  assert.match(out, /^ +docs\/team\.md:1 holds an email address$/m, `${FAILS}: the address at HEAD is not named by file and line:\n${out}`);
  assert.match(out, new RegExp(`^ +data/work\\.json:\\d+ holds a member-id field \\(commit ${added}\\)$`, 'm'), `${FAILS}: the work list in history is not named by file, line and commit:\n${out}`);
  assert.doesNotMatch(out, /4127|Mira|Quell|lanternfold\.io/, `the checklist printed what it found:\n${out}`);
  assert.doesNotMatch(out, /keeper@example\.com/, `an address at a reserved domain was found:\n${out}`);
});

// The waiting list: an invented plugin repository that fails SP3 in a file waiting.json names for
// it, read as dazzer-io/dazzer-plugin.
const PLUGIN = 'dazzer-io/dazzer-plugin';
const SP3_WAITS = { id: 'SP3', owner: 'the server', reason: 'an invented reason' };
const waitingOn = (entries, extra = {}) => {
  const root = plugin();
  write(root, 'docs/how-it-works.md', 'As D12 says.\n');
  for (const [f, text] of Object.entries(extra)) write(root, f, text);
  write(root, '.github/checklist-waiting.json', JSON.stringify(entries));
  return root;
};
for (const [what, entries, extra, args, id, said] of [
  ['an entry outside the authorised set', [SP3_WAITS, { id: 'SU12', owner: 'the server', reason: 'invented' }], {}, ['--repo', PLUGIN], 'SU12', /not authorised in dazzer-io\/\.github checklist\/waiting\.json/],
  ['an owner the authorised set does not name', [{ ...SP3_WAITS, owner: 'Someone Else' }], {}, ['--repo', PLUGIN], 'SP3', /not authorised/],
  ['a failure outside the authorised files', [SP3_WAITS], { 'README.md': '# Lanternfold\n\nAs D12 says.\n' }, ['--repo', PLUGIN], 'SP3', /README\.md:3 names a decision number/],
  ['an entry carrying files of its own', [{ ...SP3_WAITS, files: ['docs/'] }], { 'docs/other.md': 'As D13 says.\n' }, ['--repo', PLUGIN], 'SP3', /files are set in dazzer-io\/\.github checklist\/waiting\.json/],
  ['an entry with no reason', [{ id: 'SP3', owner: 'the server' }], {}, ['--repo', PLUGIN], 'SP3', /no owner or no reason/],
  ['a repeated entry', [SP3_WAITS, SP3_WAITS], {}, ['--repo', PLUGIN], 'SP3', /listed twice/],
  ['an entry for an item that is not on', [{ id: 'BR11', owner: 'the server', reason: 'invented' }], {}, ['--repo', PLUGIN], 'BR11', /not an item on/],
  ['any entry with no --repo', [SP3_WAITS], {}, [], 'SP3', /no --repo/],
  ['an entry for another repository', [SP3_WAITS], {}, ['--repo', 'dazzer-io/elsewhere'], 'SP3', /not authorised/],
]) {
  test(`the waiting list refuses ${what}`, (t) => {
    const root = waitingOn(entries, extra);
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const { code, out } = run(root, ...args);
    assert.equal(code, 1, `${FAILS}: ${what} exited ${code}\n${out}`);
    const block = out.split(/\n(?=\S)/).find((b) => new RegExp(`^fail +${id}:`).test(b)) ?? '';
    assert.match(block, said, `${FAILS}: ${what} is not refused under ${id}\n${out}`);
  });
}

test('an authorised entry whose failures all sit in its files waits on its owner and fails nothing; one whose item passes is refused', (t) => {
  const root = waitingOn([SP3_WAITS]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const held = run(root, '--repo', PLUGIN);
  assert.match(held.out, /^waiting +SP3: waiting on the server: an invented reason\n +docs\/how-it-works\.md:1 names a decision number$/m, `the authorised entry is not printed as waiting:\n${held.out}`);
  assert.match(held.out, /^checklist: (\d+) of \d+, 1 waiting$/m, `the count does not say one item waits:\n${held.out}`);
  assert.equal(held.code, 0, `an authorised waiting item failed the run:\n${held.out}`);
  rmSync(join(root, 'docs/how-it-works.md'));
  const passes = run(root, '--repo', PLUGIN);
  assert.equal(passes.code, 1, `${FAILS}: an entry for an item that passes was kept:\n${passes.out}`);
  assert.match(passes.out, /^fail +SP3:[\s\S]*SP3 passes; remove it/m, `${FAILS}: an entry for an item that passes is not refused:\n${passes.out}`);
});

// The authorised set can only shrink: every entry is one of the items handed to the server,
// its files among those named here, so an added item, owner or file is red here and a removal is not.
const HANDED = {
  SP3: ['docs/decisions/0003-one-way-in.md', 'docs/how-it-works.md'],
  R3: ['README.md'],
  R4: ['README.md'],
  R10: ['README.md'],
  BR3: ['source/words.json', 'plugins/dazzer/instructions/copilot.md', 'docs/decisions/0003-one-way-in.md', 'source/rulebook/using-dazzer/SKILL.md', 'plugins/dazzer/skills/using-dazzer/SKILL.md', 'store/claude/skills/using-dazzer/SKILL.md', 'store/dazzer/skills/using-dazzer/SKILL.md'],
  CL1: ['docs/install.md', 'README.md'],
  DP14: ['docs/install.md', 'docs/install/', 'tools.manifest.json'],
  IN3: ['docs/install.md', 'docs/install/', 'tools.manifest.json'],
  IN5: ['docs/install.md', 'docs/install/', 'tools.manifest.json'],
  DA4: ['docs/decisions/0004-four-things.md'],
  IN6: ['docs/install.md'],
};
test('checklist/waiting.json authorises only the plugin items handed to the server, each within its named files', () => {
  const set = JSON.parse(readFileSync(join(ROOT, 'checklist', 'waiting.json'), 'utf8'));
  assert.deepEqual(Object.keys(set), [PLUGIN], `${FAILS}: waiting.json authorises a repository other than ${PLUGIN}`);
  const bad = [];
  const seen = new Set();
  for (const e of set[PLUGIN]) {
    if (!HANDED[e.id] || e.owner !== 'the server') bad.push(`${e.id} waiting on ${e.owner} is not handed to the server`);
    if (!Array.isArray(e.files) || !e.files.length) bad.push(`${e.id} names no files`);
    else for (const f of e.files) if (!(HANDED[e.id] ?? []).includes(f)) bad.push(`${e.id} adds the file ${f}`);
    if (seen.has(e.id)) bad.push(`${e.id} is listed twice`);
    seen.add(e.id);
  }
  assert.deepEqual(bad, [], `${FAILS}: the authorised set grew:\n${bad.join('\n')}`);
});

test('the checklist action hands run.mjs the calling repository', () => {
  const action = parse(readFileSync(join(ROOT, 'checklist/action.yml'), 'utf8'));
  const step = action.runs.steps.find((s) => /run\.mjs/.test(s.run ?? ''));
  assert.match(step.run, /--repo "\$CHECKLIST_REPO"/, 'the checklist action does not pass --repo');
  assert.match(step.run, /--reports "\$CHECKLIST_REPORTS"/, 'the checklist action does not pass --reports');
  assert.equal(step.env?.CHECKLIST_REPORTS, '${{ inputs.reports }}', 'the checklist action does not pass its reports input');
  assert.equal(step.env?.CHECKLIST_REPO, '${{ github.repository }}', 'the checklist action does not pass the calling repository');
  assert.match(step.run, /--keyed-result "\$CHECKLIST_KEYED_RESULT"/, 'the checklist action does not pass --keyed-result');
  assert.equal(step.env?.CHECKLIST_KEYED_RESULT, '${{ inputs.keyed-result }}', 'the checklist action does not pass its keyed-result input');
  assert.match(step.run, /--keyed-states "\$CHECKLIST_KEYED_STATES"/, `${FAILS}: the checklist action does not pass --keyed-states`);
  assert.equal(step.env?.CHECKLIST_KEYED_STATES, '${{ inputs.keyed-states }}', `${FAILS}: the checklist action does not pass its keyed-states input`);
  // The keyed mode's step writes its three states as the step output states, which the action hands on.
  const keyed = action.runs.steps.find((s) => /run\.mjs" --keyed\b/.test(s.run ?? ''));
  assert.ok(keyed?.id, `${FAILS}: the keyed step has no id, so its states cannot be read`);
  assert.equal(action.outputs?.['keyed-states']?.value, `\${{ steps.${keyed.id}.outputs.states }}`, `${FAILS}: the action does not hand on the keyed run's states as its keyed-states output`);
});

// The keyed run (--keyed) reads CL3, R8 and DA3 alone, the one run handed the key; the full run,
// which runs the checked repository's own generator (CL1, CL2), reads them not and takes the keyed
// run's result for them.
test('the keyed run reads CL3, R8 and DA3 alone, and the full run leaves them to it', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const keyed = run(root, '--keyed');
  assert.deepEqual([...keyed.out.matchAll(/^(?:pass|fail|unknown|waiting|n\/a|later|off|live|judgment) +(\w+)/gm)].map((m) => m[1]), KEYED, `the keyed run read other items:\n${keyed.out}`);
  assert.match(keyed.out, /^checklist: 3 of 3$/m, `the keyed run does not count its three items:\n${keyed.out}`);
  const full = run(root);
  for (const id of KEYED) assert.match(full.out, new RegExp(`^pass +${id}: read by the keyed run \\(mode: keyed, in a job of its own\\), whose result is success$`, 'm'), `the full run does not pass ${id} on the keyed run's success:\n${full.out}`);
  assert.equal(full.code, 0, `the full run failed on a keyed result of success:\n${full.out}`);
});

// The full run never reads green on what no keyed run read: CL3, R8 and DA3 pass only on the
// keyed job's result success, and fail on any other result or none.
test('the full run fails CL3, R8 and DA3 unless the keyed run\'s result is success', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [what, args, said] of [
    ['no keyed result', [], /no keyed run result was handed/],
    ['an empty keyed result', ['--keyed-result', ''], /no keyed run result was handed/],
    ['a failed keyed run', ['--keyed-result', 'failure'], /the keyed run did not pass: its result is failure/],
    ['a skipped keyed run', ['--keyed-result', 'skipped'], /the keyed run did not pass: its result is skipped/],
  ]) {
    const { code, out } = spawnRun({ ...process.env, LEAK_CHECK_KEY: KEY }, root, ['--names', NAMES, ...args]);
    assert.equal(code, 1, `${FAILS}: the full run with ${what} passed:\n${out}`);
    for (const id of KEYED) assert.match(out, new RegExp(`^fail +${id}: [^\\n]*\\n +${said.source}`, 'm'), `${FAILS}: the full run with ${what} does not fail ${id}, saying why:\n${out}`);
    assert.match(out, new RegExp(`Checklist::.*\\b${KEYED.join('\\b.*\\b')}\\b`), `${FAILS}: the error line does not name CL3, R8 and DA3 with ${what}:\n${out}`);
  }
});

// The full run prints and scores CL3, R8 and DA3 as the keyed run read them, carried as its step
// output: a keyed n/a stays n/a and leaves the count, never a pass. What is carried absent,
// unreadable or for other items reads unknown, and an unknown fails.
test('the full run carries the keyed run\'s own reading of CL3, R8 and DA3, and fails what it cannot read', (t) => {
  const root = plugin();
  const scratch = mkdtempSync(join(tmpdir(), 'checklist-carried-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(scratch, { recursive: true, force: true }); });
  rmSync(join(root, 'AGENTS.md'));
  const output = join(scratch, 'output');
  writeFileSync(output, '');
  const keyed = spawnRun({ ...process.env, LEAK_CHECK_KEY: KEY, GITHUB_OUTPUT: output }, root, ['--names', NAMES, '--keyed']);
  assert.match(keyed.out, /^n\/a +DA3:/m, `the keyed run does not read DA3 n/a with no AGENTS.md:\n${keyed.out}`);
  const states = /^states=(.*)$/m.exec(readFileSync(output, 'utf8'))?.[1];
  assert.equal(states?.split(' ').sort().join(' '), 'CL3=pass DA3=n/a R8=pass', `${FAILS}: the keyed run does not write its three states as the step output states:\n${readFileSync(output, 'utf8')}`);
  const count = (out) => /^checklist: (\d+) of (\d+)/m.exec(out)?.slice(1).map(Number);
  const carried = run(root, '--keyed-result', 'success', '--keyed-states', states);
  assert.match(carried.out, /^n\/a +DA3: /m, `${FAILS}: the full run does not print DA3 n/a as the keyed run read it:\n${carried.out}`);
  assert.doesNotMatch(carried.out, /^(pass|fail|unknown|waiting) +DA3/m, `${FAILS}: the full run reads DA3 as more than the keyed run's n/a:\n${carried.out}`);
  const [n, m] = count(run(root).out);
  assert.deepEqual(count(carried.out), [n - 1, m - 1], `${FAILS}: the full run counts DA3 the keyed run read n/a:\n${carried.out}`);
  for (const [what, args, ids, said] of [
    ['no keyed states', [], KEYED, /unknown, and an unknown is never a pass: no keyed states were handed/],
    ['empty keyed states', ['--keyed-states', ''], KEYED, /unknown, and an unknown is never a pass: no keyed states were handed/],
    ['unreadable keyed states', ['--keyed-states', 'CL3=pass R8=maybe DA3=pass'], KEYED, /unknown, and an unknown is never a pass: the keyed states handed cannot be read/],
    ['keyed states for another item', ['--keyed-states', `${PASSED} CL4=pass`], KEYED, /unknown, and an unknown is never a pass: the keyed states handed cannot be read/],
    ['keyed states listing an item twice', ['--keyed-states', `${PASSED} R8=pass`], KEYED, /unknown, and an unknown is never a pass: the keyed states handed cannot be read/],
    ['keyed states missing DA3', ['--keyed-states', 'CL3=pass R8=pass'], ['DA3'], /unknown, and an unknown is never a pass: the keyed states handed hold none for DA3/],
    ['a keyed fail', ['--keyed-states', 'CL3=fail R8=pass DA3=pass'], ['CL3'], /the keyed run read it fail/],
  ]) {
    const { code, out } = run(root, '--keyed-result', 'success', ...args);
    assert.equal(code, 1, `${FAILS}: the full run with ${what} passed:\n${out}`);
    for (const id of ids) assert.match(out, new RegExp(`^fail +${id}: [^\\n]*\\n +[^\\n]*${said.source}`, 'm'), `${FAILS}: the full run with ${what} does not fail ${id}, saying why:\n${out}`);
    for (const id of KEYED.filter((x) => !ids.includes(x))) assert.match(out, new RegExp(`^pass +${id}: read by the keyed run`, 'm'), `the full run with ${what} does not pass ${id} as carried:\n${out}`);
  }
  // The keyed job's result still gates: a carried pass under a failed keyed job fails.
  assert.match(run(root, '--keyed-result', 'failure', '--keyed-states', PASSED).out, /^fail +R8: [^\n]*\n +the keyed run did not pass: its result is failure/m, `${FAILS}: carried passes stand in for a failed keyed job`);
});

// The full run carries CL3, R8 and DA3 only from a keyed run its caller really wired: it reads the
// calling workflow and job GitHub names (GITHUB_WORKFLOW_REF, GITHUB_JOB) from the checkout, so a
// caller writing success itself, or handing another job's result, fails all three.
test('the full run reads its caller\'s wiring, and fails CL3, R8 and DA3 on any but a keyed job\'s result and states', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const NOT_READ = 'the keyed wiring could not be read';
  // A run under GitHub carries the names of the job running these tests; each case names its own or none.
  const fullRun = (env) => spawnRun({ ...withoutKey(), GITHUB_WORKFLOW_REF: '', GITHUB_JOB: '', ...env }, root, ['--keyed-result', 'success', '--keyed-states', PASSED]);
  const passed = fullRun(CALLER);
  for (const id of KEYED) assert.match(passed.out, new RegExp(`^pass +${id}: read by the keyed run`, 'm'), `a caller wired to its keyed job does not pass ${id}:\n${passed.out}`);
  for (const [what, wf, env, said] of [
    ['a caller writing keyed-result success and the states itself', wired({ result: 'success', states: PASSED }), CALLER, /not one keyed job's needs/],
    ['a caller handing the result and states of a job that runs no keyed mode', wired({ mode: 'full' }), CALLER, /does not hand on as checklist the keyed-states of a checklist step run with mode: keyed/],
    ['a caller handing the result of a job it does not need', wired({ needs: 'lint' }), CALLER, /does not need keyed/],
    ['a caller handing another job\'s result', wired({ result: '${{ needs.lint.result }}' }), CALLER, /not one keyed job's needs/],
    ['a keyed job whose output is not the keyed states', wired({ output: '${{ steps.read.outputs.other }}' }), CALLER, /does not hand on as checklist/],
    ['a run naming no calling workflow or job', wired(), {}, /name no calling workflow and job/],
    ['a calling workflow the checkout does not hold', wired(), { ...CALLER, GITHUB_WORKFLOW_REF: 'lanternfold/lanternfold/.github/workflows/gone.yml@refs/heads/main' }, /cannot be read from the checkout/],
    ['a calling job the workflow does not hold', wired(), { ...CALLER, GITHUB_JOB: 'gone' }, /cannot be read from the checkout with a job gone/],
    ['a calling job that runs no full checklist step', wired(), { ...CALLER, GITHUB_JOB: 'lint' }, /runs no full checklist step/],
  ]) {
    write(root, '.github/workflows/checklist.yml', wf);
    const { code, out } = fullRun(env);
    assert.equal(code, 1, `${FAILS}: the full run passed ${what}:\n${out}`);
    for (const id of KEYED) assert.match(out, new RegExp(`^fail +${id}: [^\\n]*\\n +${NOT_READ}, so nothing the keyed run read is carried: [^\\n]*${said.source}`, 'm'), `${FAILS}: the full run does not fail ${id} on ${what}, saying why:\n${out}`);
  }
});

// The keyed run is its own entry point in what it loads: run.mjs imports only node: built-ins and
// the leak check's and internal-names' helpers, so a package another step rewrote never runs beside
// the key. Read statically, and run from a copy holding no package at all.
test('the keyed run loads only node: built-ins and the leak check and internal-names helpers', (t) => {
  const seen = new Set();
  const bad = [];
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/^\s*(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const spec = m[1] ?? m[2];
      if (spec.startsWith('node:')) continue;
      const target = join(dirname(file), spec);
      const rel = target.slice(ROOT.length).replace(/^\/+/, '');
      if (!spec.startsWith('.') || !/^(leak-check|scripts)\/[^/]+\.mjs$/.test(rel)) { bad.push(`${file.slice(ROOT.length)} imports ${spec}`); continue; }
      walk(target);
    }
  };
  walk(RUN);
  assert.deepEqual(bad, [], `the keyed run's static imports reach beyond node: and the leak check and internal-names helpers:\n${bad.join('\n')}`);
  const copy = mkdtempSync(join(tmpdir(), 'checklist-bare-'));
  const root = plugin();
  t.after(() => { rmSync(copy, { recursive: true, force: true }); rmSync(root, { recursive: true, force: true }); });
  for (const dir of ['checklist', 'leak-check', 'scripts']) {
    for (const f of readdirSync(join(ROOT, dir)).filter((x) => /\.(mjs|json)$/.test(x))) write(copy, `${dir}/${f}`, readFileSync(join(ROOT, dir, f), 'utf8'));
  }
  const bareRun = (...args) => { const r = spawnSync(process.execPath, [join(copy, 'checklist', 'run.mjs'), '--root', root, '--names', NAMES, ...args], { encoding: 'utf8', env: { ...process.env, LEAK_CHECK_KEY: KEY } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const keyed = bareRun('--keyed');
  assert.match(keyed.out, /^checklist: 3 of 3$/m, `the keyed run needs a package to run:\n${keyed.out}`);
  assert.match(bareRun().out, /yaml/, 'the full run ran with no YAML reader, so the copy proves nothing');
});

// The action: the keyed mode runs in a job of the caller's own, sets up nothing, and is the one step
// whose environment holds the key; the full mode sets LEAK_CHECK_KEY empty, and a key handed to it
// fails the action before anything is set up.
const actionSteps = () => parse(readFileSync(join(ROOT, 'checklist/action.yml'), 'utf8')).runs.steps;
const keyedStep = (steps = actionSteps()) => steps.find((s) => /run\.mjs" --keyed\b/.test(s.run ?? ''));
const fullStep = (steps = actionSteps()) => steps.find((s) => /run\.mjs/.test(s.run ?? '') && !/--keyed(?!-)/.test(s.run));
test('the checklist action hands the key to its keyed mode alone, never to the full run', () => {
  const action = parse(readFileSync(join(ROOT, 'checklist/action.yml'), 'utf8'));
  assert.equal(action.inputs?.mode?.default, 'full', 'checklist/action.yml has no mode input, full by default');
  assert.ok(action.inputs?.['leak-check-key'], 'checklist/action.yml has no leak-check-key input');
  const steps = actionSteps();
  const keyed = keyedStep(steps);
  const full = fullStep(steps);
  assert.ok(keyed, 'no step runs run.mjs --keyed');
  assert.equal(keyed.env?.LEAK_CHECK_KEY, '${{ inputs.leak-check-key }}', 'the keyed step is not handed the leak-check-key input as LEAK_CHECK_KEY');
  assert.match(String(keyed.if), /inputs\.mode == 'keyed'/, 'the keyed step runs outside the keyed mode');
  assert.doesNotMatch(keyed.run, /npm|node_modules/, 'the keyed step installs or reads a package');
  assert.equal(full.env?.LEAK_CHECK_KEY, '', 'the full step does not set LEAK_CHECK_KEY empty');
  assert.match(String(full.if), /inputs\.mode != 'keyed'/, 'the full step runs in the keyed mode');
  for (const s of steps.filter((x) => x !== keyed)) {
    assert.doesNotMatch(JSON.stringify({ ...s, if: undefined }), /leak-check-key/, `the step "${s.name}" reads the key`);
  }
  // The keyed mode sets up nothing: every step that uses another action runs in the full mode alone.
  for (const s of steps.filter((x) => x.uses)) assert.match(String(s.if), /^\$\{\{ inputs\.mode != 'keyed' \}\}$/, `the step "${s.name}" (${s.uses}) runs in the keyed mode, beside the key`);
  // A key handed to the full mode fails the step before anything is set up, pointing at mode: keyed.
  const refuse = steps.findIndex((s) => /inputs\.leak-check-key != ''/.test(String(s.if)));
  // A key set in the caller's job or workflow env reaches the full mode's steps as LEAK_CHECK_KEY too.
  assert.match(String(steps[refuse]?.if), /^\$\{\{ inputs\.mode != 'keyed' && \(inputs\.leak-check-key != '' \|\| env\.LEAK_CHECK_KEY != ''\) \}\}$/, `${FAILS}: a key in the caller's env is not refused in the full mode: ${steps[refuse]?.if}`);
  assert.ok(refuse !== -1 && /inputs\.mode != 'keyed'/.test(String(steps[refuse].if)) && /exit 1/.test(steps[refuse].run ?? '') && /mode: keyed/.test(steps[refuse].run ?? ''), `${FAILS}: a key handed to the full mode is not refused, pointing at mode: keyed`);
  assert.ok(steps.slice(0, refuse).every((s) => !s.uses && !/run\.mjs|npm/.test(s.run ?? '')), `${FAILS}: something is set up or run before a key handed to the full mode is refused`);
  assert.equal(steps[refuse].env, undefined, 'the refusal step holds an environment of its own');
});

// The steps' own scripts, run here: the keyed mode handed no key stops red, as the leak check does
// with no key, and the full mode refuses a mode it does not know.
test('the action\'s keyed mode handed no key fails, and an unknown mode is refused', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...withoutKey(), ...CALLER, CHECKLIST_ACTION: join(ROOT, 'checklist'), CHECKLIST_PATH: root, CHECKLIST_KIND: '', CHECKLIST_REPO: '', CHECKLIST_REPORTS: '', CHECKLIST_INVENTORY: '' };
  const sh = (step, more) => { const r = spawnSync('bash', ['-e', '-c', step.run], { encoding: 'utf8', env: { ...env, ...more } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const bare = sh(keyedStep(), { LEAK_CHECK_KEY: '', CHECKLIST_MODE: 'keyed' });
  assert.equal(bare.code, 1, `${FAILS}: the keyed mode handed no key passed:\n${bare.out}`);
  assert.match(bare.out, /no key/, `the keyed mode handed no key does not say so:\n${bare.out}`);
  const odd = sh(fullStep(), { LEAK_CHECK_KEY: '', CHECKLIST_MODE: 'keyd' });
  assert.notEqual(odd.code, 0, `an unknown mode ran:\n${odd.out}`);
  const full = sh(fullStep(), { LEAK_CHECK_KEY: '', CHECKLIST_MODE: 'full', CHECKLIST_KEYED_RESULT: '' });
  assert.match(full.out, /^fail +R8: [^\n]*\n +no keyed run result was handed/m, `${FAILS}: the full mode handed no keyed result does not fail R8:\n${full.out}`);
  const passed = sh(fullStep(), { LEAK_CHECK_KEY: '', CHECKLIST_MODE: 'full', CHECKLIST_KEYED_RESULT: 'success', CHECKLIST_KEYED_STATES: PASSED });
  assert.match(passed.out, /^pass +R8: read by the keyed run/m, `the full mode does not pass R8 on the keyed result success:\n${passed.out}`);
});

// CL3 reads every tracked path's file and folder names against the keyed machinery phrases, naming
// a finding by its hash and printing the path with that segment hidden. It keeps no plain list.
test('CL3 refuses a folder named by a machinery phrase by hash, never printing it, and keeps no plain list', (t) => {
  const root = plugin();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(JSON.parse(readFileSync(ITEMS, 'utf8')).find((i) => i.id === 'CL3').internalPaths, undefined, 'CL3 keeps a plain list of internal folder names');
  write(root, `tools/${PHRASE.replace(' ', '_')}/kit.mjs`, 'export {};\n');
  const keyed = run(root, '--keyed');
  assert.match(keyed.out, /^fail +CL3: [^\n]*\n +tools\/\[hidden\]\/kit\.mjs: a machinery phrase in its file or folder name \(hash [0-9a-f]{64}\)$/m, `${FAILS}: a folder named by a machinery phrase is not refused by hidden path and hash:\n${keyed.out}`);
  assert.doesNotMatch(keyed.out, /quiet/i, `CL3 printed the phrase it found:\n${keyed.out}`);
});
