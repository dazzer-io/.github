// This repository is public: it is the organisation's profile, its community defaults and the
// shared checks other repositories call. These tests hold what a stranger reading it meets: every
// workflow grants its token nothing at the top and pins every action by its full commit id, the
// community files are present and say what they promise, and no document or comment carries an
// internal reference. Every failure starts "Could not find", and each test lists every miss.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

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
    // Every folder holding an action of its own has its pins kept current, or they go stale.
    const watched = (d.updates ?? []).filter((u) => u['package-ecosystem'] === 'github-actions').flatMap((u) => [u.directory, ...(u.directories ?? [])]).filter(Boolean);
    const held = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter((f) => /(^|\/)action\.ya?ml$/.test(f)).map((f) => `/${f.replace(/\/?action\.ya?ml$/, '')}`);
    for (const dir of held) if (!watched.includes(dir)) misses.push(`Could not find dependabot.yml keeping the pins of ${dir} current: its github-actions updates watch ${JSON.stringify(watched)}`);
    for (const u of d.updates ?? []) {
      if (!(u.cooldown?.['default-days'] > 0)) misses.push(`Could not find a cooldown on dependabot.yml's ${u['package-ecosystem']} updates`);
      if (!isMap(u.groups) || !Object.values(u.groups).some((g) => Array.isArray(g.patterns) && g.patterns.length)) misses.push(`Could not find dependabot.yml grouping its ${u['package-ecosystem']} updates`);
    }
  }
  assert.ok(!misses.length, misses.join('\n'));
});

// The people this repository names as its code owners, read from .github/CODEOWNERS and never typed
// here: each owner login's first segment, capitalised (a login a-b-c names A). A team (org/team) is no person.
const OWNERS = [...(text('.github/CODEOWNERS') ?? '').replace(/#.*$/gm, '').matchAll(/(?<=^|\s)@([A-Za-z0-9]+)(?:-[A-Za-z0-9-]*)?(?=\s|$)/gm)]
  .map((m) => m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()).filter((n, i, all) => all.indexOf(n) === i);
// What no document or comment here may carry. Private repository names are not among them: the leak
// check step of decide-tests covers them with the same matcher, under the key this file is not given.
// Compliance programmes are named as a family, so the test says nothing of which one the company keeps.
const FAULTS = [
  ['a decision number', /\bdecisions? \d|\(decisions? [\d, and]+\)|\bD\d{1,3}\b/],
  ['a task or ticket id', /\br-\d+\.\d+\b|\bDZ-\d+\b|\bm\d+-[a-z]+-[a-z]+/],
  ['a person', OWNERS.length ? new RegExp(`\\b(?:${OWNERS.join('|')})\\b`) : /(?!)/],
  ['a compliance programme', /\bSOC ?[1-3]\b|\bISO(?:\/IEC)? ?27001\b|\bHIPAA\b|\bPCI[ -]?DSS\b|\bFedRAMP\b/i],
  ['a promise of an AI review', /\bAI review/i],
  ['a private path', /(?:^|[\s(`'"])(?:~\/(?:Dev|Desktop|Documents)\b|\/Users\/|work\/[a-z])|\.claude\//],
  ['a commit id', /(?<![\w@./-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w-])/],
];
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

test('no document or comment carries an internal reference: a decision number, a task id, a person, a private path, a commit id or a promise the checks do not keep', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean).filter((f) => !f.startsWith('test/fixtures/'));
  assert.ok(files.includes('README.md') && files.includes('leak-check/scan.mjs'), `Could not find this repository's files as git tracks them: ${files.length} read`);
  // The leak-check step in decide-tests covers private names with the same matcher.
  const misses = [];
  let read = 0;
  for (const f of files) {
    const t = text(f);
    if (t === null) continue;
    proseOf(f, t).forEach((l, i) => {
      if (!l) return;
      read += 1;
      for (const [what, re] of FAULTS) if (re.test(l)) misses.push(`Could not find ${f}:${i + 1} free of ${what}: ${l.trim().slice(0, 160)}`);
    });
  }
  assert.ok(read >= 1000, `Could not find the documents and comments to read: ${read} lines read`);
  if (!OWNERS.length) misses.push('Could not find an owner login in .github/CODEOWNERS, so no person\'s name was read for');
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
    ['brand/invented.svg', `<svg xmlns="http://www.w3.org/2000/svg" id="D12">\n<title>Notes (decision 12)</title>\n<text x="1"><tspan>${OWNERS[0] ?? ''}</tspan>\n<tspan>said so</tspan></text>\n</svg>`, ['2 a decision number', '3 a person']],
  ]) {
    const got = faultsOf(f, t);
    if (JSON.stringify(got) !== JSON.stringify(want)) misses.push(`Could not find the invented ${f} read with faults ${JSON.stringify(want)}: ${JSON.stringify(got)} found`);
  }
  assert.ok(!misses.length, `${misses.join('\n')}\n(${misses.length} lines)`);
});

// The front page a stranger meets on github.com/dazzer-io: the brand files, the profile that opens
// with the logo, the line and the signature picture, and the mailboxes the community files name.
// The profile names its pictures by their raw address on main, because the organisation page
// renders the README outside this repository's folders.
const RAW = 'https://raw.githubusercontent.com/dazzer-io/.github/main/';
const BRAND_SVG = ['brand/logo-light.svg', 'brand/logo-dark.svg', 'brand/mark.svg', 'brand/team-memory-light.svg', 'brand/team-memory-dark.svg'];
const LINE = "Your team's decisions, in the AI tools you already use.";
const SENTENCE = "Your team settles something in one AI chat, and the next chat never hears about it. Dazzer keeps what you decide, with who said it and when, and your AI checks it before it answers, in Claude, Codex, Cursor or GitHub Copilot.";
// How Dazzer differs from the memory a stranger's AI already keeps of them.
const COMPARISON = 'Your AI remembers you. Dazzer is how it knows what everyone else on your team decided.';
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
    if (lines > 24) misses.push(`Could not find profile/README.md at most 24 lines long: it has ${lines}`);
    const comparisons = profile.split(COMPARISON).length - 1;
    if (comparisons !== 1) misses.push(`Could not find profile/README.md saying ${COMPARISON} once, word for word: it says it ${comparisons} times`);
    const first = profile.indexOf('<picture>');
    // A centred picture needs one wrapper around it; nothing else may come before the logo.
    if (first < 0 || !/^(?:<(?:div|p) align="center">)?$/.test(profile.slice(0, first).trim())) misses.push('Could not find profile/README.md opening with a <picture>');
    for (const w of [
      `<source media="(prefers-color-scheme: dark)" srcset="${RAW}brand/logo-dark.svg">`, `<img src="${RAW}brand/logo-light.svg" alt="Dazzer"`,
      `**${LINE}**`, SENTENCE,
      `<source media="(prefers-color-scheme: dark)" srcset="${RAW}brand/team-memory-dark.svg">`, `<img src="${RAW}brand/team-memory-light.svg" alt="`,
      'support@dazzer.io', 'https://github.com/dazzer-io/.github/blob/main/SECURITY.md', 'MIT',
    ]) if (!profile.includes(w)) misses.push(`Could not find profile/README.md saying ${w}`);
    // Step one, between the sentence and the links: what a stranger adds to an AI tool first.
    const rows = profile.split('\n');
    const step = rows.findIndex((l) => /^1\. .*https:\/\/graph\.dazzer\.io\/mcp/.test(l));
    if (!(step > rows.findIndex((l) => l.includes(SENTENCE)) && step < rows.findIndex((l) => l.includes('support@dazzer.io')))) misses.push('Could not find profile/README.md giving step one between its sentence and its links: a line opening "1. " with the connection address https://graph.dazzer.io/mcp');
    for (const piece of profile.split(RAW).slice(1)) {
      const f = /^[\w./-]+/.exec(piece)?.[0] ?? '';
      if (!f || !existsSync(at(f))) misses.push(`Could not find ${f || 'a file name after ' + RAW}, which profile/README.md shows`);
    }
  }
  // The shared repository's README carries the comparison too, as its own paragraph directly
  // before the one that says what this repository holds.
  const home = (text('README.md') ?? '').split('\n');
  const said = home.filter((l) => l.includes(COMPARISON)).length;
  const row = home.findIndex((l) => l === COMPARISON);
  let next = row + 1;
  while (row >= 0 && next < home.length && !home[next].trim()) next += 1;
  if (said !== 1 || row < 1 || home[row - 1].trim() || next === row + 1 || !home[next]?.startsWith('This repository is the public home')) misses.push(`Could not find README.md saying ${COMPARISON} once, word for word, as its own paragraph directly before the paragraph that begins "This repository is the public home": it says it on ${said} rows`);
  for (const [f, mailbox] of [['SECURITY.md', 'security@dazzer.io'], ['CONTRIBUTING.md', 'support@dazzer.io'], ['.github/ISSUE_TEMPLATE/config.yml', 'support@dazzer.io']]) {
    const t = text(f);
    if (t !== null && !t.includes(mailbox)) misses.push(`Could not find ${f} naming ${mailbox}`);
  }
  const brand = text('brand/README.md');
  if (brand !== null) for (const w of ['logo-light.svg', 'logo-dark.svg', 'mark.svg', 'team-memory-light.svg', 'team-memory-dark.svg', 'share.png']) if (!brand.includes(w)) misses.push(`Could not find brand/README.md saying ${w}`);
  assert.ok(!misses.length, `${misses.join('\n')}\n(${misses.length} lines: ${FRONT_FAULT})`);
});

// The code is MIT; the name, logo and brand pictures are not. The licence names the company, and both
// READMEs carve the brand out of it, so nobody reads the pictures as free to reuse. A picture copied
// out of brand/ leaves brand/README.md behind, so each SVG carries the note itself, as a comment on
// the line after its opening <svg> tag (brand/share.png, a PNG, is covered by brand/README.md alone).
const TRADEMARK = '<!-- The Dazzer name, logo and brand pictures are trademarks of Dazzer Ltd. and are not licensed under MIT; see brand/README.md. -->';
test('the licence names Dazzer Ltd., the READMEs keep the name, logo and brand pictures out of MIT, and each brand SVG carries the trademark note', () => {
  const misses = [];
  const licence = text('LICENSE') ?? '';
  if (!licence.includes('Copyright (c) 2026 Dazzer Ltd.')) misses.push('Could not find LICENSE reading "Copyright (c) 2026 Dazzer Ltd."');
  if (!licence.startsWith('MIT License')) misses.push('Could not find LICENSE as the MIT License');
  for (const f of ['README.md', 'brand/README.md']) {
    const t = (text(f) ?? '').replace(/\s+/g, ' ');
    if (!/name, logo and brand pictures are trademarks of Dazzer Ltd\. and are not licensed under MIT/.test(t)) misses.push(`Could not find ${f} saying the name, logo and brand pictures are trademarks of Dazzer Ltd. and are not licensed under MIT`);
  }
  for (const f of BRAND_SVG) {
    const lines = (text(f) ?? '').split('\n');
    if (!/^<svg\b[^>]*>$/.test(lines[0]) || lines[1] !== TRADEMARK) misses.push(`Could not find ${f} carrying the trademark note`);
  }
  assert.ok(!misses.length, misses.join('\n'));
});
