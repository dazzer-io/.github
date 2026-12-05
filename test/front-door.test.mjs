// This repository is public: it is the organisation's profile, its community defaults and the
// shared checks other repositories call. These tests hold what a stranger reading it meets: every
// workflow grants its token nothing at the top and pins every action by its full commit id, the
// community files are present and say what they promise, and no document or comment carries an
// internal reference. Every failure starts "Could not find", and each test lists every miss.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { loadList, oneWay } from '../leak-check/hashes.mjs';
import { matcher } from '../leak-check/scan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const at = (f) => join(ROOT, f);
const text = (f) => (existsSync(at(f)) ? readFileSync(at(f), 'utf8') : null);
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/;

test('every workflow grants its token nothing at the top, each job names its own grant, and every action is pinned by its full commit id', () => {
  const dir = at('.github/workflows');
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  const SHARED = ['codeql.yml', 'decide-tests.yml', 'engineer-review.yml', 'security-scan.yml'];
  assert.ok(SHARED.every((f) => files.includes(f)), `Could not find the shared workflows ${SHARED.join(', ')} in .github/workflows: ${JSON.stringify(files)} found`);
  const misses = [];
  for (const f of files) {
    const wf = parse(readFileSync(join(dir, f), 'utf8'));
    if (!isMap(wf.permissions) || Object.keys(wf.permissions).length) misses.push(`Could not find ${f} granting its token nothing at the top (permissions: {}): it reads ${JSON.stringify(wf.permissions ?? null)}`);
    for (const [id, job] of Object.entries(wf.jobs ?? {})) {
      if (!isMap(job.permissions)) misses.push(`Could not find ${f}'s job ${id} naming its own grant as a map: it reads ${JSON.stringify(job.permissions ?? null)}`);
      const uses = [job.uses, ...(job.steps ?? []).map((s) => s.uses)].filter((u) => typeof u === 'string');
      for (const u of uses) if (!u.startsWith('./') && !PINNED.test(u)) misses.push(`Could not find ${f}'s job ${id} pinning ${u} by its full commit id`);
    }
  }
  for (const u of ['dazzer-io/.github/leak-check@v1', 'dazzer-io/.github/.github/workflows/codeql.yml@main', 'actions/checkout@main', 'actions/checkout@3d3c42e']) {
    if (PINNED.test(u)) misses.push(`Could not find ${u} refused as not pinned by its full commit id`);
  }
  assert.ok(!misses.length, misses.join('\n'));
});

test('the community files are present and say what they promise: licence, security policy, contributing, issue forms, pull request template, owners, dependency updates and the profile', () => {
  const misses = [];
  const says = (f, words) => {
    const t = text(f);
    if (t === null) { misses.push(`Could not find ${f}`); return; }
    for (const w of words) if (!(w instanceof RegExp ? w.test(t) : t.includes(w))) misses.push(`Could not find ${f} saying ${w}`);
  };
  says('LICENSE', ['MIT License', 'Copyright (c) 2026 Dazzer', 'Permission is hereby granted, free of charge']);
  says('SECURITY.md', ['**Security** tab', '**Report a vulnerability**', /within 5 business days/i, /within 10 business days/i, /coordinated disclosure/i]);
  says('CONTRIBUTING.md', ['SECURITY.md', 'https://dazzer.io']);
  says('.github/pull_request_template.md', ['## What this changes']);
  says('.github/CODEOWNERS', [/^\* @ben-dazzer$/m]);
  says('profile/README.md', ['https://github.com/dazzer-io/dazzer-plugin', 'https://dazzer.io', /trademarks? of Dazzer/]);
  // GitHub's default labels; a form naming any other adds nothing in a repository without it.
  const LABELS = new Set(['bug', 'documentation', 'duplicate', 'enhancement', 'good first issue', 'help wanted', 'invalid', 'question', 'wontfix']);
  for (const f of ['.github/ISSUE_TEMPLATE/bug-report.yml', '.github/ISSUE_TEMPLATE/feature-request.yml']) {
    const t = text(f);
    if (t === null) { misses.push(`Could not find ${f}`); continue; }
    const form = parse(t);
    if (!form.name || !form.description || !Array.isArray(form.body) || !form.body.some((b) => b.validations?.required === true)) misses.push(`Could not find ${f} as an issue form with a name, a description and a required field`);
    for (const l of form.labels ?? []) if (!LABELS.has(l)) misses.push(`Could not find ${f}'s label ${l} among GitHub's default labels`);
  }
  const config = text('.github/ISSUE_TEMPLATE/config.yml');
  if (config === null) misses.push('Could not find .github/ISSUE_TEMPLATE/config.yml');
  else {
    const c = parse(config);
    const urls = (c.contact_links ?? []).map((l) => l.url);
    if (c.blank_issues_enabled !== false) misses.push(`Could not find blank issues turned off in config.yml: blank_issues_enabled reads ${JSON.stringify(c.blank_issues_enabled ?? null)}`);
    if (!urls.some((u) => /SECURITY\.md$|\/security\b/.test(u ?? ''))) misses.push(`Could not find config.yml sending security reports to the security policy: ${JSON.stringify(urls)}`);
    if (!urls.some((u) => u === 'https://dazzer.io')) misses.push(`Could not find config.yml sending questions to https://dazzer.io: ${JSON.stringify(urls)}`);
  }
  const deps = text('.github/dependabot.yml');
  if (deps === null) misses.push('Could not find .github/dependabot.yml');
  else {
    const d = parse(deps);
    const ecosystems = (d.updates ?? []).map((u) => u['package-ecosystem']);
    for (const e of ['github-actions', 'npm']) if (!ecosystems.includes(e)) misses.push(`Could not find dependabot.yml keeping ${e} current: it names ${JSON.stringify(ecosystems)}`);
    for (const u of d.updates ?? []) {
      if (!(u.cooldown?.['default-days'] > 0)) misses.push(`Could not find a cooldown on dependabot.yml's ${u['package-ecosystem']} updates`);
      if (!isMap(u.groups) || !Object.values(u.groups).some((g) => Array.isArray(g.patterns) && g.patterns.length)) misses.push(`Could not find dependabot.yml grouping its ${u['package-ecosystem']} updates`);
    }
  }
  assert.ok(!misses.length, misses.join('\n'));
});

// The checks that judge which machine a job runs on and that record test times are internal: they
// live in a private repository, and nothing here holds, names or calls them. A tracked file under
// either folder, their workflow or their tests, or a line naming one of their files, is refused.
const INTERNAL = ['mach' + 'ine-rule', 'test' + '-times'];
const INTERNAL_FILE = new RegExp(`^(?:${INTERNAL.join('|')})/|^\\.github/workflows/(?:${INTERNAL.join('|')})\\.ya?ml$|^test/(?:fixtures/)?(?:${INTERNAL.join('|')})`);
// A name may carry on after a hyphen (an internal word, a hyphen, then more), so the word runs on through
// letters, digits and hyphens before the ending is read.
const INTERNAL_NAME = new RegExp(`\\b(?:${INTERNAL.join('|')})[\\w-]*(?:/|\\.ya?ml\\b|\\.test\\.mjs\\b)`);
const INTERNAL_FAULT = 'the fresh repository holds an internal check file';

test('no internal check is held, named or called: no folder, workflow or test of the machine line or the test times', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.ok(files.includes('README.md'), `Could not find this repository's files as git sees them: ${files.length} read`);
  const misses = files.filter((f) => INTERNAL_FILE.test(f)).map((f) => `Could not find this repository free of ${f}: ${INTERNAL_FAULT}`);
  for (const dir of INTERNAL) if (existsSync(at(dir))) misses.push(`Could not find this repository free of the folder ${dir}/: ${INTERNAL_FAULT}`);
  for (const f of files) {
    const t = text(f);
    if (t === null || f.startsWith('test/fixtures/')) continue;
    t.split('\n').forEach((l, i) => { if (INTERNAL_NAME.test(l)) misses.push(`Could not find ${f}:${i + 1} free of a name of an internal check file: ${l.trim().slice(0, 160)}`); });
  }
  // The rule refuses what it is for and nothing more: invented paths, read the same way.
  const [MR, TT] = INTERNAL;
  for (const [f, want] of [[`${MR}/judge.mjs`, true], [`${TT}/record.mjs`, true], [`.github/workflows/${MR}.yml`, true], [`test/${MR}.test.mjs`, true], [`test/fixtures/${TT}/history.json`, true], ['leak-check/scan.mjs', false], ['test/front-door.test.mjs', false]]) {
    if (INTERNAL_FILE.test(f) !== want) misses.push(`Could not find ${f} ${want ? 'refused' : 'admitted'} by the internal-file rule`);
  }
  for (const [l, want] of [[`  run: node --test test/${MR}-ruleset.test.mjs`, true], [`# see .github/workflows/${TT}-record.yml`, true], [`${MR}/judge.mjs`, true], ['  run: node --test test/front-door.test.mjs', false], [`the ${MR} word, with no file ending`, false]]) {
    if (INTERNAL_NAME.test(l) !== want) misses.push(`Could not find "${l}" ${want ? 'refused' : 'admitted'} by the internal-name rule`);
  }
  assert.ok(!misses.length, `${misses.join('\n')}\n(${misses.length} lines)`);
});

// What no document or comment here may carry. The private repositories are read through the leak
// check's one-way list (leak-check/hashes.mjs), so this file names none of them.
const FAULTS = [
  ['a decision number', /\bdecisions? \d|\(decisions? [\d, and]+\)|\bD\d{1,3}\b/],
  ['a task or ticket id', /\br-\d+\.\d+\b|\bDZ-\d+\b/],
  ['a person', /\bBen\b|\boperator\b/i],
  ['a compliance programme', /\bSOC ?2\b|\bsoc2\b/i],
  ['a promise of an AI review', /\bAI review/i],
  ['the private records repository', /\brecords repository\b/i],
  ['a private path', /(?:^|[\s(`'"])(?:~\/(?:Dev|Desktop|Documents)\b|\/Users\/|work\/[a-z])|\.claude\//],
  ['a commit id', /(?<![\w@./-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w-])/],
];
// The leak check's own list, keyed with the organisation's key, read from LEAK_CHECK_KEY as the scanner
// reads it. While the list is not written yet, or no key is set, the run says so and reads no private
// name beyond the faults above; the leak check step of the decide-tests check, which is handed the key,
// stops red on a missing list.
const LIST = at('leak-check/hashes.json');
const KEY = process.env.LEAK_CHECK_KEY;
// A matcher over a one-way list's private repositories: a line gives the hashes of the private
// names it holds, matched as the leak check matches them (beside the owner, or alone when hyphenated).
const privateNames = (file, key) => {
  const { repositories } = loadList(file, key);
  const match = matcher({ key, repositories, all: repositories }, { owner: 'dazzer-io' });
  return { size: repositories.size, match: (line) => match(line, '').map((f) => f.hash) };
};
// A workflow or an action: a YAML file whose top holds jobs (a workflow, a caller's included) or runs
// (an action). What a user meets of one is not only its comments: its step and job names, input
// descriptions, run scripts and the messages they print are read by every caller.
const isWorkflow = (f, t) => {
  if (!/\.ya?ml$/.test(f)) return false;
  try { const y = parse(t); return isMap(y) && (isMap(y.jobs) || isMap(y.runs)); } catch { return /^\.github\/workflows\//.test(f); }
};
// The prose of a file: all of a document, an issue form, a workflow or an action, the comments of
// code and of other YAML. An action pinned by its full commit id (uses: owner/repo@<40 hex>) is
// not a commit id named in prose: the commit-id fault reads no id that follows an @. A picture's
// prose is what a reader sees or hears of it, its <title> and <text>, each read on the line it starts.
const proseOf = (f, t) => {
  if (/\.svg$/.test(f)) {
    const lines = t.split('\n').map(() => '');
    for (const m of t.matchAll(/<(title|text)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
      const at = t.slice(0, m.index).split('\n').length - 1;
      lines[at] = `${lines[at]} ${m[2].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}`.trim();
    }
    return lines;
  }
  if (/\.md$/.test(f) || f.startsWith('.github/ISSUE_TEMPLATE/') || f === 'LICENSE' || isWorkflow(f, t)) return t.split('\n');
  const marker = /\.(?:mjs|js)$/.test(f) ? /^\s*(?:\/\/|\/?\*)|\s\/\/\s/ : /\.ya?ml$|CODEOWNERS$/.test(f) ? /^\s*#|\s#\s/ : null;
  if (!marker) return [];
  return t.split('\n').map((l) => { const m = marker.exec(l); return m ? l.slice(m.index) : ''; });
};

test('no document or comment carries an internal reference: a decision number, a task id, a person, a private repository, a private path, a commit id or a promise the checks do not keep', (ctx) => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean).filter((f) => !f.startsWith('test/fixtures/'));
  assert.ok(files.includes('README.md') && files.includes('leak-check/scan.mjs'), `Could not find this repository's files as git tracks them: ${files.length} read`);
  const names = existsSync(LIST) && KEY ? privateNames(LIST, KEY) : null;
  if (names) assert.ok(names.size >= 1, `Could not find the private repositories in leak-check/hashes.json: ${names.size} found`);
  else ctx.diagnostic(KEY ? 'leak-check/hashes.json is not written yet: no private repository name read here' : 'no key in LEAK_CHECK_KEY: the keyed list cannot be read, so no private repository name is read here');
  const misses = [];
  let read = 0;
  for (const f of files) {
    const t = text(f);
    if (t === null) continue;
    proseOf(f, t).forEach((l, i) => {
      if (!l) return;
      read += 1;
      for (const [what, re] of FAULTS) if (re.test(l)) misses.push(`Could not find ${f}:${i + 1} free of ${what}: ${l.trim().slice(0, 160)}`);
      for (const h of names?.match(l) ?? []) misses.push(`Could not find ${f}:${i + 1} free of the private repository hashed ${h}`);
    });
  }
  assert.ok(read >= 1000, `Could not find the documents and comments to read: ${read} lines read`);
  // The reader reads a workflow whole: an invented workflow's printed message is refused, its
  // pinned action is not, and a comment of other YAML is still read.
  const wf = ['name: Invented', 'on: push', 'jobs:', '  check:', '    runs-on: ubuntu-latest', '    steps:',
    '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    '      - run: |', '          echo "::error::refused (decision 12)."'].join('\n');
  const faultsOf = (f, t) => proseOf(f, t).flatMap((l, i) => FAULTS.filter(([, re]) => l && re.test(l)).map(([what]) => `${i + 1} ${what}`));
  for (const [f, t, want] of [
    ['.github/workflows/invented.yml', wf, ['9 a decision number']],
    ['invented/action.yml', 'name: Invented\ndescription: Says hello (decision 12).\nruns:\n  using: composite\n  steps: []', ['2 a decision number']],
    ['.github/invented.yml', 'version: 2 # decision 12\nnote: decision 12', ['1 a decision number']],
    // A picture's prose is its title and its text, wherever a tag breaks them; its attributes are drawing.
    ['brand/invented.svg', '<svg xmlns="http://www.w3.org/2000/svg" id="D12">\n<title>Notes (decision 12)</title>\n<text x="1"><tspan>Ben</tspan>\n<tspan>said so</tspan></text>\n</svg>', ['2 a decision number', '3 a person']],
  ]) {
    const got = faultsOf(f, t);
    if (JSON.stringify(got) !== JSON.stringify(want)) misses.push(`Could not find the invented ${f} read with faults ${JSON.stringify(want)}: ${JSON.stringify(got)} found`);
  }
  assert.ok(!misses.length, `${misses.join('\n')}\n(${misses.length} lines)`);
});

// The private names are read through the one-way list alone: a list of invented names, written
// under the system's temp folder, finds each beside its owner or alone when hyphenated, never a
// public name or an ordinary word, and says no plain name.
test('a private repository is found in prose through the one-way list alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'front-door-'));
  const file = join(dir, 'hashes.json');
  const key = 'invented-key';
  writeFileSync(file, JSON.stringify({ repositories: ['quillon-harbour', 'brackwater'].map((n) => oneWay(n, key)) }));
  const { size, match } = privateNames(file, key);
  assert.equal(size, 2, `Could not find both invented names in the list: ${size} read`);
  const misses = [];
  for (const [line, want] of [
    ['// the Quillon-Harbour notes', 1], ['see dazzer-io/brackwater for more', 1], ['# brackwater alone is a word', 0],
    ['https://github.com/dazzer-io/dazzer-plugin', 0], ['nothing private here', 0],
  ]) if (match(line).length !== want) misses.push(`Could not find ${want} private name(s) in "${line}": ${match(line).length} found`);
  assert.ok(!misses.length, misses.join('\n'));
  assert.ok(match('dazzer-io/brackwater').every((h) => /^[0-9a-f]{64}$/.test(h)), 'Could not find the finding told by its hash alone');
});

// The front page a stranger meets on github.com/dazzer-io: the brand files, the profile that opens
// with the logo, the line and the signature picture, and the mailboxes the community files name.
// The profile names its pictures by their raw address on main, because the organisation page
// renders the README outside this repository's folders.
const RAW = 'https://raw.githubusercontent.com/dazzer-io/.github/main/';
const BRAND_SVG = ['brand/logo-light.svg', 'brand/logo-dark.svg', 'brand/mark.svg', 'brand/team-memory-light.svg', 'brand/team-memory-dark.svg'];
const LINE = "Your team's decisions, in the AI tools you already use.";
const SENTENCE = "Your team settles something in one AI chat, and the next chat never hears about it. Dazzer keeps what you decide, with who said it and when, and your AI checks it before it answers, in Claude, Codex, Cursor or GitHub Copilot.";
const CAPTION = "Maya decided it in Claude on Monday. On Thursday, Sam's AI in Cursor already knew.";
// The plugin does not run in the ChatGPT app, so the front page never shows it there.
const NOT_SHOWN = 'ChatGPT';
// The website's former headline, retired from the public front page.
const OLD_LINE = 'Say it in ' + 'Claude. Find it in GPT.';
const REFUSED_IN_SVG = [
  ['a script', /<script\b/i], ['an event attribute', /\son[a-z]+\s*=/i], ['a link (href or xlink:href)', /\bhref\s*=/i],
  ['a url(', /url\(/i], ['an @import', /@import\b/i], ['a data: address', /\bdata:/i],
];
const FRONT_FAULT = 'the profile page lacks the logo, the line or the picture, or a community file lacks its mailbox';

test('the front page holds the brand files, a profile that opens with the logo, the line and the signature picture, and the community files name their mailboxes', () => {
  const misses = [];
  for (const f of [...BRAND_SVG, 'brand/share.png', 'brand/README.md']) if (!existsSync(at(f))) misses.push(`Could not find ${f}`);
  for (const f of BRAND_SVG) {
    const t = text(f);
    if (t === null) continue;
    if (t.includes(OLD_LINE)) misses.push(`Could not find ${f} free of the retired line ${OLD_LINE}`);
    if (t.includes(NOT_SHOWN)) misses.push(`Could not find ${f} free of ${NOT_SHOWN}`);
    if (/^brand\/team-memory/.test(f) && !t.includes(CAPTION)) misses.push(`Could not find ${f} captioned ${CAPTION}`);
    if (!/^(?:<\?xml[^>]*>\s*)?<svg\b[^>]*\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*\bviewBox="[\d.\s-]+"/.test(t.trim()) || !/<\/svg>\s*$/.test(t)) misses.push(`Could not find ${f} as an SVG with a viewBox`);
    // GitHub shows an SVG as an image: it loads no font and no outside file, so the logo's word is drawn.
    if (/^brand\/(?:logo|mark)/.test(f) && /<text\b/.test(t)) misses.push(`Could not find ${f} free of <text>: its word must be drawn as outlines`);
  }
  // Every picture in brand/ is drawn whole: no script, no event handler and nothing it would fetch or embed.
  for (const f of readdirSync(at('brand')).filter((n) => n.endsWith('.svg')).map((n) => `brand/${n}`)) {
    const t = text(f);
    for (const [what, re] of REFUSED_IN_SVG) if (re.test(t)) misses.push(`Could not find ${f} free of ${what}`);
  }
  if (existsSync(at('brand/share.png'))) {
    const png = readFileSync(at('brand/share.png'));
    const isPng = png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && png.toString('latin1', 12, 16) === 'IHDR';
    const size = isPng ? `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` : 'not a PNG';
    if (size !== '1280x640') misses.push(`Could not find brand/share.png as a 1280x640 PNG: it reads ${size}`);
  }
  const profile = text('profile/README.md');
  if (profile === null) misses.push('Could not find profile/README.md');
  else {
    if (profile.includes(OLD_LINE)) misses.push(`Could not find profile/README.md free of the retired line ${OLD_LINE}`);
    if (profile.includes(NOT_SHOWN)) misses.push(`Could not find profile/README.md free of ${NOT_SHOWN}`);
    const lines = profile.trimEnd().split('\n').length;
    if (lines > 22) misses.push(`Could not find profile/README.md at most 22 lines long: it has ${lines}`);
    const first = profile.indexOf('<picture>');
    // A centred picture needs one wrapper around it; nothing else may come before the logo.
    if (first < 0 || !/^(?:<(?:div|p) align="center">)?$/.test(profile.slice(0, first).trim())) misses.push('Could not find profile/README.md opening with a <picture>');
    for (const w of [
      `<source media="(prefers-color-scheme: dark)" srcset="${RAW}brand/logo-dark.svg">`, `<img src="${RAW}brand/logo-light.svg" alt="Dazzer"`,
      `**${LINE}**`, SENTENCE,
      `<source media="(prefers-color-scheme: dark)" srcset="${RAW}brand/team-memory-dark.svg">`, `<img src="${RAW}brand/team-memory-light.svg" alt="`,
      'support@dazzer.io', 'https://github.com/dazzer-io/.github/blob/main/SECURITY.md', 'MIT',
    ]) if (!profile.includes(w)) misses.push(`Could not find profile/README.md saying ${w}`);
    for (const piece of profile.split(RAW).slice(1)) {
      const f = /^[\w./-]+/.exec(piece)?.[0] ?? '';
      if (!f || !existsSync(at(f))) misses.push(`Could not find ${f || 'a file name after ' + RAW}, which profile/README.md shows`);
    }
  }
  for (const [f, mailbox] of [['SECURITY.md', 'security@dazzer.io'], ['CONTRIBUTING.md', 'support@dazzer.io'], ['.github/ISSUE_TEMPLATE/config.yml', 'support@dazzer.io']]) {
    const t = text(f);
    if (t !== null && !t.includes(mailbox)) misses.push(`Could not find ${f} naming ${mailbox}`);
  }
  const brand = text('brand/README.md');
  if (brand !== null) for (const w of ['logo-light.svg', 'logo-dark.svg', 'mark.svg', 'team-memory-light.svg', 'team-memory-dark.svg', 'share.png']) if (!brand.includes(w)) misses.push(`Could not find brand/README.md saying ${w}`);
  assert.ok(!misses.length, `${misses.join('\n')}\n(${misses.length} lines: ${FRONT_FAULT})`);
});

// The code is MIT; the name, logo and brand pictures are not. The licence names the company, and both
// READMEs carve the brand out of it, so nobody reads the pictures as free to reuse.
test('the licence names Dazzer Ltd., and the READMEs keep the name, logo and brand pictures out of MIT', () => {
  const misses = [];
  const licence = text('LICENSE') ?? '';
  if (!licence.includes('Copyright (c) 2026 Dazzer Ltd.')) misses.push('Could not find LICENSE reading "Copyright (c) 2026 Dazzer Ltd."');
  if (!licence.startsWith('MIT License')) misses.push('Could not find LICENSE as the MIT License');
  for (const f of ['README.md', 'brand/README.md']) {
    const t = (text(f) ?? '').replace(/\s+/g, ' ');
    if (!/name, logo and brand pictures are trademarks of Dazzer Ltd\. and are not licensed under MIT/.test(t)) misses.push(`Could not find ${f} saying the name, logo and brand pictures are trademarks of Dazzer Ltd. and are not licensed under MIT`);
  }
  assert.ok(!misses.length, misses.join('\n'));
});
