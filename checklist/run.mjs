// The public repository checklist: reads items.json beside this file, runs every file reader that
// is on for the kind of repository it is called in, and names the items read elsewhere (live, by a
// weekly reading of GitHub settings, the website and the listings; judgment, by a person or a
// reader test). It prints one line per item and "checklist: N of M", M being the file items on for
// this repository, and exits 1 naming every on item that fails. An item is switched, or marked
// later with its reason, in items.json, never here. The readers read the checkout alone: no
// network, no secret.
//
//   node checklist/run.mjs [--root <checkout>] [--items <items.json>] [--kind org-home,plugin]
//
// The kind is read from the checkout when --kind is empty: a profile/README.md makes it the
// organisation's home, a plugins/ or .claude-plugin folder a plugin.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';

const { values: opt } = parseArgs({ options: { root: { type: 'string' }, items: { type: 'string' }, kind: { type: 'string' } } });
const ROOT = opt.root || process.cwd();
const ITEMS = opt.items || fileURLToPath(new URL('items.json', import.meta.url));
const BRAND_HOME = 'https://raw.githubusercontent.com/dazzer-io/.github/main/brand/';

// Every file git tracks or would track, so a new file counts before it is added.
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter((f) => f && existsSync(join(ROOT, f)) && statSync(join(ROOT, f)).isFile());
const has = (f) => existsSync(join(ROOT, f));
const read = (f) => (has(f) && statSync(join(ROOT, f)).isFile() ? readFileSync(join(ROOT, f), 'utf8') : null);
const yamlOf = (f) => { try { return parse(read(f) ?? ''); } catch { return null; } };
const first = (...names) => names.find((f) => read(f) !== null);
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const workflows = () => files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f)).map((f) => ({ f, wf: (isMap(yamlOf(f)) ? yamlOf(f) : {}), text: read(f) }));
const actions = () => files.filter((f) => /(^|\/)action\.ya?ml$/.test(f)).map((f) => ({ f, a: (isMap(yamlOf(f)) ? yamlOf(f) : {}), text: read(f) }));
const markdown = () => files.filter((f) => f.endsWith('.md'));
// Markdown with its fenced code blocks blanked, so an example is not read as the page.
const prose = (t) => { let fence = false; return t.split('\n').map((l) => { if (/^\s{0,3}(```|~~~)/.test(l)) { fence = !fence; return ''; } return fence ? '' : l; }); };
const triggers = (wf) => (typeof wf.on === 'string' ? [wf.on] : Array.isArray(wf.on) ? wf.on : Object.keys(wf.on ?? {}));
const stepsOf = () => [
  ...workflows().flatMap(({ f, wf }) => Object.values(wf.jobs ?? {}).flatMap((j) => [{ uses: j?.uses, job: true }, ...(j?.steps ?? [])]).map((s) => [f, s ?? {}])),
  ...actions().flatMap(({ f, a }) => (a.runs?.steps ?? []).map((s) => [f, s ?? {}])),
];

// CODEOWNERS as GitHub reads it: the last pattern matching a path decides, and a pattern with no
// owner leaves the path unowned.
const owned = (rules, path) => {
  let owners = [];
  for (const [p, ...who] of rules) {
    const body = p.replace(/^\/|\/$/g, '');
    const anchored = p.startsWith('/') || body.includes('/');
    const glob = body.split('**').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('.*');
    if (new RegExp(`${anchored ? '^' : '(^|/)'}${glob}${p.endsWith('/') ? '/' : '(/|$)'}`).test(path)) owners = who;
  }
  return owners.length > 0;
};

// What a reader reads when it reads only part of its item's rule; the rest is read elsewhere.
const READS = {
  'no-empty-files': 'empty files; orphans and placeholders are not read',
  'readme-first-sentence': 'word count; whether it names the outcome is judged',
  'image-alt-text': 'alt text; markdown lint is not read',
  'agents-md-size': 'size; what AGENTS.md holds is judged',
  'workflow-permissions': 'each workflow top; the organisation default is live',
  codeowners: 'owner coverage; CODEOWNERS errors are live',
  'no-binaries': 'compiled binaries; webhooks are live',
};

// Each reader returns what it found wrong; an empty list passes.
const READERS = {
  'no-tests-in-bundle': () => files.filter((f) => /^plugins\//.test(f) && /\.test\.|(^|\/)(fixtures|__tests__|tests?)\//.test(f)).map((f) => `${f} ships to users`),
  'hooks-fetch-nothing': () => files.filter((f) => /(^|\/)hooks\//.test(f)).flatMap((f) => (read(f) ?? '').split('\n').flatMap((l, i) => (/\b(npx|curl|wget)\s|\bnpm\s+(i|install|add)\b|\bpip3?\s+install\b/.test(l) ? [`${f}:${i + 1} fetches at run time`] : []))),
  'no-empty-files': () => files.filter((f) => readFileSync(join(ROOT, f)).toString('latin1').trim() === '').map((f) => `${f} is empty`),
  'readme-first-sentence': () => {
    const t = read('README.md');
    if (t === null) return ['README.md is absent'];
    const para = [];
    for (const l of prose(t)) {
      const s = l.trim();
      if (!s || /^(#|<|!\[|\[!\[|>|\||[-*] |\d+\. )/.test(s)) { if (para.length) break; continue; }
      para.push(s);
    }
    const sentence = para.join(' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split(/(?<=[.!?:])\s/)[0];
    const words = sentence.split(/\s+/).filter(Boolean).length;
    if (!words) return ['README.md has no opening sentence'];
    return words >= 25 ? [`README.md opens with a sentence of ${words} words`] : [];
  },
  'readme-visual': () => (/<picture>|!\[|```mermaid/.test((read('README.md') ?? '').split('\n').slice(0, 50).join('\n')) ? [] : ['README.md shows no picture or diagram in its first 50 lines']),
  'readme-plain-words': () => {
    const t = read('README.md');
    if (t === null) return ['README.md is absent'];
    const MARKETING = /\b(seamless(ly)?|revolutionary|cutting-edge|game-chang(er|ing)|supercharge[sd]?|blazing(ly)?|world-class|best-in-class|effortless(ly)?|unleash(es)?|next-generation)\b/i;
    return t.split('\n').flatMap((l, i) => [
      ...(l.includes('—') ? [`README.md:${i + 1} has an em dash`] : []),
      ...(/^#{1,6}\s+\p{Extended_Pictographic}/u.test(l) ? [`README.md:${i + 1} starts a heading with an emoji`] : []),
      ...(MARKETING.test(l) ? [`README.md:${i + 1} says "${l.match(MARKETING)[0]}"`] : []),
    ]);
  },
  'image-alt-text': () => markdown().flatMap((f) => prose(read(f) ?? '').flatMap((l, i) => [
    ...[...l.matchAll(/!\[([^\]]*)\]\(/g)].filter((m) => !m[1].trim()).map(() => `${f}:${i + 1} has an image with no alt text`),
    ...[...l.matchAll(/<img\b[^>]*>/gi)].filter((m) => !/\balt\s*=\s*("\s*[^"\s][^"]*"|'\s*[^'\s][^']*')/i.test(m[0])).map(() => `${f}:${i + 1} has an <img> with no alt text`),
  ])),
  // The organisation's home holds the issue forms every repository shares; a product repository
  // holds none, so one queue serves them all.
  'issue-forms': (kinds) => {
    const forms = files.filter((f) => /^\.github\/ISSUE_TEMPLATE\//.test(f));
    if (!kinds.includes('org-home')) return forms.map((f) => `${f} is kept here; the organisation's issue forms apply`);
    const c = yamlOf('.github/ISSUE_TEMPLATE/config.yml');
    const urls = (c?.contact_links ?? []).map((l) => String(l?.url ?? ''));
    const security = (u) => /SECURITY\.md$|\/security\b/.test(u);
    return [
      ...(forms.some((f) => /\.ya?ml$/.test(f) && !/\/config\.ya?ml$/.test(f)) ? [] : ['.github/ISSUE_TEMPLATE holds no issue form']),
      ...(c?.blank_issues_enabled === false ? [] : ['.github/ISSUE_TEMPLATE/config.yml does not turn blank issues off']),
      ...(urls.some(security) ? [] : ['.github/ISSUE_TEMPLATE/config.yml sends no security report to the security policy']),
      ...(urls.some((u) => !security(u)) ? [] : ['.github/ISSUE_TEMPLATE/config.yml names no support route']),
    ];
  },
  'agents-md': () => [
    ...(read('CLAUDE.md') !== null && read('CLAUDE.md').trim() !== '@AGENTS.md' ? ['CLAUDE.md is not exactly @AGENTS.md'] : []),
    ...(read('CLAUDE.md') !== null && read('AGENTS.md') === null ? ['CLAUDE.md points at an AGENTS.md that is absent'] : []),
    ...files.filter((f) => /(^|\/)(copilot-instructions\.md|GEMINI\.md)$|(^|\/)\.cursor\/rules/.test(f)).map((f) => `${f} is a second agent instruction file`),
  ],
  'agents-md-size': () => {
    const t = read('AGENTS.md');
    if (t === null) return [];
    const lines = t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
    const bytes = Buffer.byteLength(t);
    return [...(lines >= 200 ? [`AGENTS.md has ${lines} lines`] : []), ...(bytes >= 32 * 1024 ? [`AGENTS.md is ${bytes} bytes`] : [])];
  },
  'logo-home': () => markdown().flatMap((f) => prose(read(f) ?? '').flatMap((l, i) => [...l.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|\b(?:src|srcset)\s*=\s*"([^"]+)"/gi)]
    .map((m) => (m[1] ?? m[2]).trim().split(/\s/)[0])
    .filter((u) => /logo[^/]*$/i.test(u) && !u.startsWith(BRAND_HOME))
    .map((u) => `${f}:${i + 1} loads a logo from ${u}, not the brand home`))),
  'readme-logo': () => {
    const head = (read('README.md') ?? '').split('\n').slice(0, 15).join('\n');
    return /<picture>/.test(head) && /prefers-color-scheme:\s*dark/.test(head) && /<img\b[^>]*\balt\s*=\s*"\s*[^"\s][^"]*"/.test(head) ? [] : ['README.md does not open with a light and dark logo picture with alt text'];
  },
  'no-top-bin': () => files.filter((f) => /(^|\/)\.claude-plugin\/plugin\.json$/.test(f)).map((f) => f.replace(/\.claude-plugin\/plugin\.json$/, ''))
    .filter((b) => files.some((f) => f.startsWith(`${b}bin/`))).map((b) => `${b || './'}bin/ is a top-level bin folder in a plugin bundle`),
  'security-policy': () => {
    const f = first('SECURITY.md', '.github/SECURITY.md', 'docs/SECURITY.md');
    if (!f) return ['no SECURITY.md'];
    const t = read(f);
    return [
      ...(/[\w.+-]+@[\w-]+\.[\w.]+|Report a vulnerability/i.test(t) ? [] : [`${f} names no private contact`]),
      ...(/disclos/i.test(t) ? [] : [`${f} says nothing of disclosure`]),
      ...(/\b\d+\s+(business\s+|working\s+)?days\b/i.test(t) ? [] : [`${f} gives no timeline in days`]),
    ];
  },
  'workflow-permissions': () => workflows().filter(({ wf }) => !(wf.permissions === 'read-all' || (isMap(wf.permissions) && Object.values(wf.permissions).every((v) => v === 'read' || v === 'none'))))
    .map(({ f, wf }) => `${f} grants its token ${JSON.stringify(wf.permissions ?? 'the default')} at the top`),
  // The item's allowAtMain names the organisation's own reusable workflows a calling job must
  // call at @main (their runners admit main alone); any other call at @main still fails.
  'actions-pinned': (kinds, item) => {
    const ups = yamlOf('.github/dependabot.yml')?.updates ?? [];
    const atMain = (s) => s.job && s.uses.endsWith('@main') && (item.allowAtMain ?? []).includes(s.uses.slice(0, -'@main'.length));
    return [
      ...stepsOf().filter(([, s]) => typeof s.uses === 'string' && !s.uses.startsWith('./') && !/^docker:\/\/.+@sha256:[0-9a-f]{64}$/.test(s.uses) && !/@[0-9a-f]{40}$/.test(s.uses) && !atMain(s))
        .map(([f, s]) => `${f} uses ${s.uses}, not pinned by its full commit id`),
      ...(ups.some((u) => u?.['package-ecosystem'] === 'github-actions') ? [] : ['.github/dependabot.yml does not keep the actions current']),
      ...ups.filter((u) => !(u?.cooldown?.['default-days'] > 0) || !isMap(u?.groups) || !Object.keys(u.groups).length).map((u) => `.github/dependabot.yml's ${u?.['package-ecosystem']} updates lack a group or a cooldown`),
    ];
  },
  'workflow-triggers': () => [
    ...workflows().flatMap(({ f, wf }) => triggers(wf).filter((t) => t === 'pull_request_target' || t === 'workflow_run').map((t) => `${f} runs on ${t}`)),
    ...[...workflows(), ...actions()].filter(({ text }) => /secrets:\s*inherit/.test(text)).map(({ f }) => `${f} passes secrets: inherit`),
    ...stepsOf().filter(([, s]) => typeof s.run === 'string' && /\$\{\{[^}]*(github\.head_ref|github\.event\.[\w.]*(title|body|head_ref|label|message|name|email|page_name)\b|github\.event\.[\w.]*head\.ref\b)/.test(s.run))
      .map(([f]) => `${f} puts untrusted input into a run script`),
  ],
  'hosted-runners': () => workflows().flatMap(({ f, wf }) => Object.entries(wf.jobs ?? {}).filter(([, j]) => /self-hosted/.test(JSON.stringify(j?.['runs-on'] ?? ''))).map(([id]) => `${f}'s job ${id} runs on a self-hosted machine`)),
  codeowners: () => {
    const f = first('CODEOWNERS', '.github/CODEOWNERS', 'docs/CODEOWNERS');
    if (!f) return ['no CODEOWNERS'];
    const rules = read(f).split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean).map((l) => l.split(/\s+/));
    return files.filter((p) => /(^|\/)(hooks|bin|scripts)\/|(^|\/)\.mcp\.json$|^\.github\/workflows\//.test(p) && !owned(rules, p)).map((p) => `${p} has no owner in ${f}`);
  },
  licence: () => {
    const f = first('LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING');
    if (!f) return ['no licence at the top level'];
    return /MIT License|Apache License|BSD \d-Clause|Redistribution and use in source and binary forms|Mozilla Public License|GNU (AFFERO |LESSER )?GENERAL PUBLIC LICENSE|ISC License/i.test(read(f)) ? [] : [`${f} is not a recognised open source licence`];
  },
  // Read from the parsed workflow, so a comment naming a scanner is not a scan.
  'static-analysis': () => (workflows().some(({ wf }) => triggers(wf).includes('pull_request') && Object.values(wf.jobs ?? {}).some((j) =>
    /(^|\/)\.github\/workflows\/codeql\.ya?ml(@|$)/.test(String(j?.uses ?? ''))
    || (j?.steps ?? []).some((s) => String(s?.uses ?? '').startsWith('github/codeql-action/')
      || String(s?.run ?? '').split('\n').some((l) => !/^\s*#/.test(l) && /(^|[\s"'(])semgrep\s+(scan|ci)\b/.test(l)))))
    ? [] : ['no workflow runs static analysis on pull requests']),
  'no-binaries': () => files.filter((f) => {
    if (/\.(exe|dll|so|dylib|jar|class|pyc|wasm|o|a)$/i.test(f)) return true;
    const b = readFileSync(join(ROOT, f)).subarray(0, 4);
    if (b.length < 4) return false;
    return b.toString('latin1') === '\x7fELF' || [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(b.readUInt32BE(0)) || b.toString('latin1', 0, 2) === 'MZ';
  }).map((f) => `${f} is a compiled binary`),
  'org-profile': () => {
    const t = read('profile/README.md');
    if (t === null) return ['profile/README.md is absent'];
    return [
      ...(/<picture>/.test(t) && /prefers-color-scheme:\s*dark/.test(t) ? [] : ['profile/README.md shows no light and dark logo pair']),
      ...(/SECURITY\.md/.test(t) ? [] : ['profile/README.md does not link the security policy']),
      ...(/\]\(https:\/\/|href="https:\/\/|<https:\/\//.test(t) ? [] : ['profile/README.md links to nothing']),
      ...(t.trimEnd().split('\n').length > 30 ? ['profile/README.md is longer than 30 lines'] : []),
    ];
  },
  'org-defaults': () => [
    ...['SECURITY.md', 'CONTRIBUTING.md'].filter((n) => !first(n, `.github/${n}`, `docs/${n}`)).map((n) => `no ${n}`),
    ...(files.some((f) => /^\.github\/ISSUE_TEMPLATE\/(?!config\.)[^/]+\.ya?ml$/.test(f)) ? [] : ['no issue form in .github/ISSUE_TEMPLATE']),
    ...(files.some((f) => /^(\.github\/|docs\/)?(pull_request_template\.md|PULL_REQUEST_TEMPLATE\/)/i.test(f)) ? [] : ['no pull request template']),
  ],
};

const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
const kinds = opt.kind ? opt.kind.split(',').map((k) => k.trim()).filter(Boolean)
  : [...(has('profile/README.md') ? ['org-home'] : []), ...(has('plugins') || has('.claude-plugin') ? ['plugin'] : [])];
console.log(`checklist: reading ${ROOT} as ${kinds.join(' and ') || 'a repository of no named kind'}`);

const failed = [];
let on = 0;
for (const it of items) {
  const name = it.reader.startsWith('file:') ? it.reader.slice(5) : null;
  if (it.repos !== 'all' && !it.repos.some((k) => kinds.includes(k))) { console.log(`n/a       ${it.id}: for ${it.repos.join(', ')} repositories`); continue; }
  if (it.state !== 'on') { console.log(`${it.state.padEnd(9)} ${it.id}: ${it.reason}`); continue; }
  if (!name) { console.log(`${it.reader.padEnd(9)} ${it.id}: ${it.reader === 'live' ? 'read by the weekly reading of settings, the website and the listings' : 'read by a person or a reader test'}`); continue; }
  on += 1;
  let problems;
  // An on item with no reader written fails: it is never a silent pass.
  try { problems = READERS[name] ? READERS[name](kinds, it) : [`no reader is named ${name}`]; } catch (e) { problems = [`the reader ${name} could not read: ${e.message}`]; }
  if (!problems.length) { console.log(`pass      ${it.id}${READS[name] ? ` (read here: ${READS[name]})` : ''}: ${it.rule}`); continue; }
  failed.push(it.id);
  console.log(`fail      ${it.id}: ${it.rule}\n${problems.map((p) => `            ${p}`).join('\n')}`);
}
console.log(`checklist: ${on - failed.length} of ${on}`);
if (failed.length) {
  console.log(`::error title=Checklist::${failed.length} required item(s) fail: ${failed.join(', ')}`);
  process.exitCode = 1;
}
