// The public repository checklist: reads items.json beside this file, runs every file reader that
// is on for the kind of repository it is called in, and names the reading that reads each item it
// does not read itself (live, the organisation's scheduled readings; judgment, a blind cold reader).
// It prints one line per item and "checklist: N of M", M being the file items on for this
// repository, and exits 1 naming every on item that fails. An on item that cannot be read (no
// report, an absent README) fails, saying why: an unknown is never a pass. An item whose rule is about
// a file the checkout does not hold (DA1 with no CLAUDE.md, DA2 and DA3 with no AGENTS.md) reads n/a,
// saying why, counted neither as on nor as a pass. The one unknown that fails
// nothing is CL6 on runtime files whose inventory entry declares report null and names the runner
// that writes no coverage report: it prints unknown, counted apart from pass, never as one. An item
// is switched, or marked later with its reason, in items.json, never here. The readers read the
// checkout alone, with no network; CL1 and CL2 also run the checkout's own node
// scripts/generate.mjs --check, in a throwaway copy of its tracked files. Every path, id and problem
// is printed through the leak check's data escape (leak-check/scan.mjs), every :: and ##[ too, so
// nothing the checked repository names can start a workflow command line.
//
// CL3, R8 and DA3 read the organisation's machinery phrases, held keyed in the list
// scripts/internal-names.mjs reads (--names, by default scripts/internal-names.json), under the
// organisation secret LEAK_CHECK_KEY, naming a finding by hash. They are read in a run of their own,
// --keyed, and only there: it reads the checkout's files and runs none of its code, and it loads
// nothing but node: built-ins and the leak check's and internal-names' helpers, never a package, so
// nothing another step installed or rewrote runs beside the key. With no key it stops red. It writes
// what it read of each, "CL3=pass R8=pass DA3=n/a", as the step output states ($GITHUB_OUTPUT). The
// full run (no --keyed), which runs the checkout's generator, reads them not: with --keyed-result,
// the keyed run's job result, anything but success, it fails them; with success, it prints and
// counts each as --keyed-states, the keyed run's states, carry it, and a state carried absent,
// unreadable or for other items reads unknown and fails. The checklist action runs the keyed run as
// a mode of its own, in a job of the caller's own, and hands the full mode that job's result and states.
// The full run takes neither on its caller's word: it reads the calling workflow and job GitHub
// names for every step (GITHUB_WORKFLOW_REF, GITHUB_JOB) from the checkout, and carries the three
// only when that job's full checklist steps hand keyed-result ${{ needs.K.result }} and keyed-states
// ${{ needs.K.outputs.O }}, K is in the job's needs, K's output O is ${{ steps.S.outputs.keyed-states }},
// and K's step S runs the checklist with mode: keyed. Any other wiring, or one it cannot read, fails them. The privacy readers use the leak check's own detectors (leak-check/scan.mjs)
// and name each finding by file and line, in history by commit too, never the text they matched.
//
// A failing item another owner holds is printed "waiting" and fails nothing, only when the checked
// repository lists it in .github/checklist-waiting.json ([{ id, owner, reason }]), waiting.json
// beside this file authorises that id and owner for --repo, and every failure of the item is in the
// files waiting.json names for it. Any other entry fails the run, and so does one whose item passes.
//
//   node checklist/run.mjs [--root <checkout>] [--items <items.json>] [--kind org-home,plugin] [--repo <owner/name>]
//                          [--reports <folder>] [--inventory <file>] [--names <list>] [--keyed] [--keyed-result <result>]
//                          [--keyed-states <"CL3=pass R8=pass DA3=n/a">]
//
// CL5 and CL6 read what the test runners reported (checklist/evidence.mjs): every JUnit and LCOV
// file in --reports and every folder beneath it, so each runner writes its own folder. Which files
// are tests, which are runtime files and which runner runs each, and which code files are held out
// and why, the checked repository says in --inventory, by default its .github/checklist-inventory.json:
// { tests: [glob], runtime: [{ glob, report: "lcov" or null, runner }], outside: [{ glob, reason }],
//   records: [{ glob, reason }] }. The checklist keeps no layout of its own.
//
// CL2 skips, noting why, the records of past runs the inventory declares under records, optional:
// files whose lines are past runs, each bound to the version it tested, whose old versions are
// history, never where the version is set. An entry with no reason, or one taking in the version
// source, a manifest, a per-tool file, a file the generator writes or a file of a shipped plugin
// bundle, fails CL2, and while any entry is wrong no file is skipped.
//
// The kind is read from the checkout when --kind is empty: a profile/README.md makes it the
// organisation's home, a plugins/ or .claude-plugin folder a plugin.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PERSONAL, SHALLOW, commitOf, data, decodings, matchTexts, matcher, personal, readHistory } from '../leak-check/scan.mjs';
import { loadNames } from '../scripts/internal-names.mjs';

const { values: opt } = parseArgs({ options: { root: { type: 'string' }, items: { type: 'string' }, kind: { type: 'string' }, repo: { type: 'string' }, reports: { type: 'string' }, inventory: { type: 'string' }, names: { type: 'string' }, keyed: { type: 'boolean' }, 'keyed-result': { type: 'string' }, 'keyed-states': { type: 'string' } } });
// A fork's pull request is handed no secret, so its keyed run stops red here, as the leak check does.
if (opt.keyed && !process.env.LEAK_CHECK_KEY) {
  console.log('::error title=Checklist::no key: the keyed run reads CL3, R8 and DA3 under LEAK_CHECK_KEY, the organisation secret handed as the action\'s leak-check-key, and none was handed');
  process.exit(1);
}
// The YAML reader is a package, and the runners' reports are read by the full run alone: the keyed
// run loads neither.
const { parse } = opt.keyed ? {} : await import('yaml');
const { coveredFiles, executedTests } = opt.keyed ? {} : await import('./evidence.mjs');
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

// The privacy readers: lock files are generated, and test folders hold invented fixtures by design.
const LOCK = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|[^/]+\.lock)$/;
const TESTS = /(^|\/)(tests?|__tests__|fixtures)\//;
const holds = (f) => `${f.path}:${f.line} holds ${PERSONAL[f.kind]}`;
// The leak check, read on pull requests as a refusal and reading history: it is where names are
// read, against the organisation's keyed list.
const LEAK_STEP = /^(\.\/leak-check|dazzer-io\/\.github\/leak-check@[0-9a-f]{40})$/;
const set = (v) => v !== undefined && v !== false && v !== 'false';
const leakCheck = () => (workflows().some(({ wf }) => triggers(wf).includes('pull_request') && Object.values(wf.jobs ?? {}).some((j) => !set(j?.['continue-on-error'])
  && (j?.steps ?? []).some((st) => LEAK_STEP.test(String(st?.uses ?? '')) && !set(st['continue-on-error']) && String(st.with?.history) !== 'false')))
  ? [] : ['no pull_request workflow runs the leak check (./leak-check or dazzer-io/.github/leak-check@<full commit>) with no continue-on-error and history on']);
// Markdown prose as a reader meets it: front matter, fenced blocks, code spans and link targets blanked.
const mdProse = (t) => {
  const lines = t.split('\n');
  if (lines[0]?.trim() === '---') { const end = lines.findIndex((l, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(l)); for (let n = 0; n <= end; n += 1) lines[n] = ''; }
  return prose(lines.join('\n')).map((l) => l.replace(/`+[^`]*`+/g, ' ').replace(/\]\([^)]*\)/g, '] ').replace(/^\s{0,3}\[[^\]]+\]:\s*\S+.*$/, '')
    .replace(/<https?:[^>]*>|https?:\/\/\S+/g, ' ').replace(/\b(href|src|srcset)\s*=\s*("[^"]*"|'[^']*')/gi, ' '));
};
// The organisation's machinery phrases, held keyed, so this public checklist holds and prints none
// of them: a matcher under LEAK_CHECK_KEY, read in the keyed run alone.
let machineryRead;
const machinery = () => (machineryRead ??= matcher({ key: process.env.LEAK_CHECK_KEY }, { phrases: { words: loadNames(opt.names || fileURLToPath(new URL('../scripts/internal-names.json', import.meta.url)), process.env.LEAK_CHECK_KEY).machinery } }));
// The phrases in f's text, each by line and keyed hash.
const machineryIn = (f) => matchTexts(machinery(), [read(f)], f).map((x) => `${f}:${x.line} names a machinery phrase (hash ${x.hash})`);
// A file an item reads that is absent leaves it unknown, and an unknown fails: never a pass.
const absent = (f) => [`${f} is absent, so there is nothing to read: unknown, and an unknown is never a pass`];
// A file an item's rule is about that is absent: the item reads n/a, never a pass, unless it found
// something else wrong.
const inapplicable = new Map();
const notApplicable = (item, f) => { inapplicable.set(item.id, `${f} is absent, so the rule has nothing to apply to`); return []; };
// A word list as one pattern: whole words, any case unless kept, a space matching any run of spaces.
const wordsRe = (words, flags = 'i') => new RegExp(`(?<![\\w-])(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|')})(?![\\w-])`, flags);
// Each line of a Markdown file's prose naming one of the words, or a decision number.
const saysWords = (f, words) => (read(f) === null ? [] : mdProse(read(f)).flatMap((l, i) => [
  ...(words.length && wordsRe(words).test(l) ? [`${f}:${i + 1} says "${l.match(wordsRe(words))[1]}"`] : []),
  ...(DISCLOSED[0][1].test(l) ? [`${f}:${i + 1} names a decision number`] : []),
]));
// The level-two headings outside fenced blocks, each with its line number.
const h2s = (t) => prose(t).flatMap((l, i) => (/^##\s+\S/.test(l) ? [{ n: i + 1, text: l.replace(/^##\s+/, '').replace(/[`*_]/g, '').trim() }] : []));
const opensWith = (text, phrases) => phrases.some((p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text));
// An item's notes, printed beneath its line and never failing it.
const notes = new Map();
const HOME_PATH = /\/Users\/[^/\s]+\/|\/home\/(?!runner\/)[^/\s]+\//;
const DISCLOSED = [
  ['a decision number', /\bD\d+\b/],
  ['a record number', /\brecords?\s+#?\d+/i],
  ['a commit id', /(?<![\w@./-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w-])/],
];

// The plugin's install facts, read from its own tools.manifest.json and never kept here.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toolsManifest = () => { try { return JSON.parse(read('tools.manifest.json')); } catch { return null; } };
const guideOf = (id) => `docs/install/${id}.md`;
// Each listed tool's guide handed to fn; a missing manifest, tool list or guide is named instead.
const eachGuide = (fn) => {
  const m = toolsManifest();
  if (!m) return ['tools.manifest.json is absent or not JSON'];
  if (!Array.isArray(m.tools) || !m.tools.length) return ['tools.manifest.json lists no tool'];
  return m.tools.flatMap((tool) => (read(guideOf(tool.id)) === null ? [`${guideOf(tool.id)} is absent: ${tool.id} has no guide of its own`] : fn(tool, guideOf(tool.id), read(guideOf(tool.id)), m)));
};
// The body under the level-two heading of exactly these words, or null where there is none.
const sectionOf = (t, name) => {
  const hs = h2s(t);
  const at = hs.findIndex((h) => h.text.toLowerCase() === name.toLowerCase());
  return at === -1 ? null : t.split('\n').slice(hs[at].n, hs[at + 1] ? hs[at + 1].n - 1 : undefined).join('\n');
};
// Every complete route a tool's install takes, as the product's onboarding pages join them
// (connectionFor and alternativeFor): the reminder steps then the tool's
// connection, unless that is null or none, and the typed alternative's steps then the connection's
// own alternative. Signing in is IN4's, never a step here.
const routesOf = (m, tool) => {
  const entry = m.installConnection?.byTool?.[tool.id];
  const conn = isMap(entry) && !('none' in entry) ? entry : null;
  const alt = tool.installReminders?.alternative;
  return [
    { name: 'route', steps: [...(tool.installReminders?.steps ?? []), ...(conn ? [conn] : [])] },
    ...(alt ? [{ name: 'typed alternative', steps: [...(alt.steps ?? []), ...(isMap(conn?.alternative) ? [conn.alternative] : [])] }] : []),
  ].filter((r) => r.steps.length);
};
const stepWords = (s) => (s?.kind === 'choose' ? s.from : s?.command);
const commandsOf = (m, tool) => routesOf(m, tool).flatMap((r) => r.steps).map((s) => s?.command).filter((c) => typeof c === 'string' && c);
// A file a generator's output names, as a whole path and not the tail of a longer one.
const named = (out, f) => new RegExp(`(^|[\\s'"\`(])${esc(f)}(?=$|[\\s'"\`):,])`, 'm').test(out);
const GENERATOR = 'scripts/generate.mjs';
const INSTALL_OPEN = '<!-- generated: install -->';
const INSTALL_CLOSE = '<!-- /generated: install -->';
// Runs the checkout's own generator with --check, by node alone, in a throwaway copy of the tracked
// files once change(copy) has planted its differences; what it printed, or null with no generator.
const generatorCheck = (change) => {
  if (!has(GENERATOR)) return null;
  const dir = mkdtempSync(join(tmpdir(), 'checklist-generate-'));
  try {
    for (const f of files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); copyFileSync(join(ROOT, f), join(dir, f)); }
    change(dir);
    const r = spawnSync(process.execPath, [GENERATOR, '--check'], { cwd: dir, encoding: 'utf8', timeout: 300000, maxBuffer: 1 << 26 });
    if (r.error) throw r.error;
    return `${r.stdout}${r.stderr}`;
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
// A pull_request workflow step running the generator's --check, or running one script that does.
const generatorGate = () => (workflows().some(({ wf }) => triggers(wf).includes('pull_request') && Object.values(wf.jobs ?? {}).some((j) => (j?.steps ?? []).some((s) => {
  const run = String(s?.run ?? '');
  return new RegExp(`${esc(GENERATOR)}\\s+--check\\b`).test(run)
    || [...run.matchAll(/\bnode\s+(?:\.\/)?(\S+\.m?js)\b/g)].some((m) => (read(m[1]) ?? '').includes(GENERATOR) && (read(m[1]) ?? '').includes('--check'));
}))) ? [] : [`no pull_request workflow runs ${GENERATOR} --check, directly or through one script it runs`]);
// An MCP address is a server's own /mcp path; a vendor's page about MCP has a longer path.
const MCP_ADDRESS = /https?:\/\/[\w.-]+(?::\d+)?\/mcp\/?(?![\w/-]|\.\w)/g;
const MANIFEST = /(^|\/)(plugin|marketplace|\.?mcp|tools\.manifest|manifest)\.json$/;

// CL6 on files no coverage report can reach, by the inventory's own declaration, with why: printed
// unknown, failing nothing and never a pass.
const unknowns = new Map();
const note = (id, line) => notes.set(id, [...(notes.get(id) ?? []), line]);
// The caller's inventory: which files are tests, which are runtime files and by what report each
// is read, and which code files are held out and why.
const INVENTORY = '.github/checklist-inventory.json';
const INVENTORY_NAME = opt.inventory ?? INVENTORY;
const globRe = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m])}$`);
const inGlobs = (globs, f) => globs.some((g) => globRe(g).test(f));
const CODE = /\.(mjs|js|cjs|ts|tsx|sh|py)$/;
let inventoryRead;
const inventory = () => {
  if (inventoryRead) return inventoryRead;
  const where = opt.inventory ? resolve(opt.inventory) : join(ROOT, INVENTORY);
  let inv;
  try { inv = JSON.parse(readFileSync(where, 'utf8')); } catch {
    return (inventoryRead = { problems: [existsSync(where) ? `${INVENTORY_NAME} is not JSON`
      : `${INVENTORY_NAME} is absent: the repository names there its test files, its runtime files with the runner of each, and the code files it holds out with why`] });
  }
  const strings = (a) => Array.isArray(a) && a.every((g) => typeof g === 'string' && g);
  const problems = [
    ...(strings(inv?.tests) ? [] : [`${INVENTORY_NAME} gives no tests list of globs`]),
    ...(Array.isArray(inv?.runtime) && inv.runtime.every((r) => typeof r?.glob === 'string' && r.glob && (r.report === 'lcov' || r.report === null))
      ? [] : [`${INVENTORY_NAME} gives no runtime list of { glob, report: "lcov" or null, runner }`]),
    ...(inv?.outside === undefined || (Array.isArray(inv.outside) && inv.outside.every((o) => typeof o?.glob === 'string' && o.glob))
      ? [] : [`${INVENTORY_NAME} gives an outside list that is not { glob, reason }`]),
  ];
  return (inventoryRead = problems.length ? { problems } : { inv: { ...inv, outside: inv.outside ?? [] }, problems: [] });
};
// The records of past runs CL2 skips: the inventory's records, [{ glob, reason }], each a file whose
// lines are past runs, each bound to the version it tested, so its old versions are history. An
// entry needs its reason, and takes in no file where a version is set or that ships: the version
// source, a manifest, a per-tool file, a file the generator writes (one its --check names once the
// file changes or once the version moves) or a file of a shipped plugin bundle. While any entry is
// wrong, nothing is skipped.
const pastRuns = (item, src, moved) => {
  const records = inventory().inv?.records;
  if (records === undefined) return { skipped: new Set(), wrong: [] };
  const nothing = 'while a records entry is wrong, no file is skipped as a record of past runs';
  if (!Array.isArray(records) || !records.every((r) => isMap(r) && typeof r.glob === 'string' && r.glob)) {
    return { skipped: new Set(), wrong: [`${INVENTORY_NAME} gives a records list that is not [{ glob, reason }]`, nothing] };
  }
  const takes = new Map(records.map((r) => [r, files.filter((f) => globRe(r.glob).test(f))]));
  const declared = [...new Set([...takes.values()].flat())];
  const touched = declared.length ? generatorCheck((dir) => { for (const f of declared) appendFileSync(join(dir, f), '\n'); }) : '';
  const perTool = items.find((i) => i.id === 'CL1')?.perTool ?? [];
  const bundles = files.filter((f) => /(^|\/)\.claude-plugin\/plugin\.json$/.test(f)).map((f) => f.replace(/\.claude-plugin\/plugin\.json$/, ''));
  const never = (f) => {
    if (f === src) return 'the version source';
    if (MANIFEST.test(f)) return 'a manifest';
    if (perTool.some((p) => new RegExp(p).test(f)) || named(moved, f) || named(touched ?? '', f)) return `a file ${GENERATOR} writes`;
    const bundle = bundles.find((b) => f.startsWith(b));
    return bundle === undefined ? null : `a file of the shipped plugin bundle ${bundle || './'}`;
  };
  const wrong = records.flatMap((r) => [
    ...(typeof r.reason === 'string' && r.reason.trim() ? [] : [`${INVENTORY_NAME} declares ${r.glob} a record of past runs with no reason`]),
    ...takes.get(r).filter(never).map((f) => `${INVENTORY_NAME} declares ${r.glob} a record of past runs, but it takes in ${f}, ${never(f)}, and that is never a record`),
  ]);
  if (wrong.length) return { skipped: new Set(), wrong: [...wrong, nothing] };
  for (const r of records) note(item.id, `a record of past runs, not read for the version: ${r.glob}: ${r.reason}`);
  return { skipped: new Set(declared), wrong: [] };
};
// The runners' reports: every JUnit and LCOV file in --reports and every folder beneath it, each
// reported path read against the checkout as given and as the disk resolves it.
let reportsRead;
const reports = () => {
  if (reportsRead) return reportsRead;
  const junit = [];
  const lcov = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) { const t = readFileSync(f, 'utf8'); if (/<testcase\b|<testsuites?\b/.test(t)) junit.push(t); else if (/^SF:/m.test(t)) lcov.push(t); }
    }
  };
  const folder = opt.reports && existsSync(opt.reports) && statSync(opt.reports).isDirectory();
  if (folder) walk(resolve(opt.reports));
  const roots = [...new Set([resolve(ROOT), realpathSync(ROOT)])];
  const relOf = (p) => {
    if (!isAbsolute(p)) return p.replace(/^\.\//, '');
    for (const r of roots) { const rel = relative(r, p); if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return rel.split('\\').join('/'); }
    try { const rel = relative(realpathSync(ROOT), realpathSync(p)); if (!rel.startsWith('..')) return rel; } catch { /* a reported file no longer on disk */ }
    return null;
  };
  const rels = (found) => new Set([...found].map(relOf).filter(Boolean));
  return (reportsRead = {
    unread: folder ? null : `no runner report was read: ${opt.reports ? `--reports ${opt.reports} is no folder` : '--reports was not given'}`,
    junit: junit.length,
    ran: rels(executedTests(junit)),
    covered: rels(coveredFiles(lcov)),
  });
};
const SCORECARD = /^ossf\/scorecard-action@[0-9a-f]{40}$/;
const UPLOAD = /^github\/codeql-action\/upload-sarif@[0-9a-f]{40}$/;
const GATE = /^(\.\/scorecard-gate|dazzer-io\/\.github\/scorecard-gate@[0-9a-f]{40})$/;

// What a reader reads when it reads only part of its item's rule; the rest is read elsewhere.
const READS = {
  'no-internal-code': 'file and folder names against the keyed machinery phrases; what code serves is not read',
  'no-empty-files': 'empty files; orphans and placeholders are not read',
  'readme-first-sentence': 'word count; whether it names the outcome is judged',
  'image-alt-text': 'alt text; markdown lint is not read',
  'agents-md-size': 'size; what AGENTS.md holds is judged',
  'workflow-permissions': 'each workflow top; the organisation default is live',
  codeowners: 'owner coverage; CODEOWNERS errors are live',
  'no-binaries': 'compiled binaries; webhooks are live',
  'no-personal-data': 'member-id fields, email and phone; names by the leak check, against its keyed list alone',
  'no-personal-data-in-history': 'member-id fields, email and phone in every blob; names by the leak check, against its keyed list alone',
  'scorecard-workflow': "the workflow on every change to main and every branch protection change; the weekly run is one of the organisation's scheduled readings",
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
  // A badge is an image whose address names a badge; a live one is a workflow's own status.
  'readme-badge': () => {
    const badges = prose(read('README.md') ?? '').flatMap((l, i) => [...l.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*\bsrc\s*=\s*"([^"]+)"/gi)]
      .map((m) => ({ n: i + 1, url: (m[1] ?? m[2]).trim() })).filter(({ url }) => /badge|shields\.io|badgen\.net/i.test(url)));
    return [
      ...(badges.length === 1 ? [] : [`README.md carries ${badges.length} badges, not one`]),
      ...badges.filter(({ url }) => !/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/workflows\/[^/]+\.ya?ml\/badge\.svg(\?\S*)?$|^https:\/\/img\.shields\.io\/github\/actions\/workflow\/status\//.test(url))
        .map(({ n, url }) => `README.md:${n} has a badge that reports no live state: ${url}`),
    ];
  },
  'readme-quickstart': () => {
    const lines = (read('README.md') ?? '').split('\n');
    const at = lines.findIndex((l, n) => n < 100 && /^\s{0,3}(```|~~~)\s*(sh|bash|shell|zsh|console)\s*$/i.test(l));
    if (at === -1) return ['README.md has no sh, bash, shell, zsh or console block in its first 100 lines'];
    const isConsole = /console/i.test(lines[at]);
    const end = lines.findIndex((l, n) => n > at && /^\s{0,3}(```|~~~)\s*$/.test(l));
    const body = lines.slice(at + 1, end === -1 ? undefined : end);
    // A line continued with a backslash is one command with the next.
    const commands = body.filter((l, n) => (isConsole ? /^\s*\$\s/.test(l) : l.trim() && !/^\s*#/.test(l) && !/\\\s*$/.test(body[n - 1] ?? ''))).length;
    return commands >= 3 && commands <= 5 ? [] : [`README.md:${at + 1} starts a quickstart of ${commands} commands, not 3 to 5`];
  },
  'readme-output-example': () => {
    const raw = (read('README.md') ?? '').split('\n');
    const lines = prose(raw.join('\n'));
    const shown = lines.some((l, n) => {
      if (!/^#{1,6}\s.*\b(examples?|output)\b/i.test(l)) return false;
      const next = lines.findIndex((h, m) => m > n && /^#{1,6}\s/.test(h));
      return raw.slice(n + 1, next === -1 ? undefined : next).some((s) => /^\s{0,3}(```|~~~)|<picture>|<img\b|!\[/.test(s));
    });
    return shown ? [] : ['README.md has no example or output heading followed by a fenced block or a picture'];
  },
  'readme-no-internal-words': () => (read('README.md') === null ? absent('README.md') : [...saysWords('README.md', []), ...machineryIn('README.md')]),
  'readme-no-mechanism-first': (kinds, item) => (read('README.md') === null ? absent('README.md') : prose(read('README.md')).slice(0, 30)
    .map((l) => l.replace(/`+[^`]*`+/g, ' ').replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ').replace(/<[^>]*>/g, ' '))
    .flatMap((l, i) => (wordsRe(item.words).test(l) ? [`README.md:${i + 1} says "${l.match(wordsRe(item.words))[1]}" in its first 30 lines`] : []))),
  // A section's part is read from how its heading opens; the parts run in the item's order.
  'readme-section-order': (kinds, item) => {
    if (read('README.md') === null) return absent('README.md');
    const parts = Object.keys(item.parts);
    let last = 0;
    return h2s(read('README.md') ?? '').flatMap(({ n, text }) => {
      const p = parts.findIndex((k) => opensWith(text, item.parts[k]));
      if (p === -1) return [`README.md:${n} "${text}" fits no part of ${parts.join(', ')}`];
      if (p < last) return [`README.md:${n} "${text}" is a ${parts[p]} section after a ${parts[last]} section`];
      last = p;
      return [];
    });
  },
  'readme-landing-page': (kinds, item) => {
    if (read('README.md') === null) return absent('README.md');
    const t = read('README.md') ?? '';
    const lines = t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
    if (lines > item.peerLines) notes.set(item.id, [`README.md runs ${lines} lines, longer than its peers' ${item.peerLines}`]);
    return h2s(t).filter(({ text }) => opensWith(text, item.historyHeadings)).map(({ n, text }) => `README.md:${n} has the section "${text}"`);
  },
  // With no AGENTS.md there is nothing the rule is about: read as not applicable, never as a pass.
  'agents-md-no-internal-words': (kinds, item) => (read('AGENTS.md') === null ? notApplicable(item, 'AGENTS.md') : [
    ...(read('AGENTS.md').split('\n')[0].trim() === '---' ? ['AGENTS.md opens with front matter'] : []),
    ...saysWords('AGENTS.md', []),
    ...machineryIn('AGENTS.md'),
  ]),
  // Case kept, so the product's own name is never a variant; the list naming the variants is no use of them.
  'one-product-noun': (kinds, item) => files.filter((f) => !LOCK.test(f) && resolve(ROOT, f) !== resolve(ITEMS)).flatMap((f) => {
    const b = readFileSync(join(ROOT, f));
    if (b.includes(0)) return [];
    const copy = /(^|\/)(rulebook|skills)\//.test(f) ? `; ${item.reason}` : '';
    return b.toString('utf8').split('\n').flatMap((l, i) => [...l.matchAll(new RegExp(wordsRe(item.variants, '').source, 'g'))].map((m) => `${f}:${i + 1} says "${m[1]}"${copy}`));
  }),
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
  // With no CLAUDE.md the first half has nothing to apply to; a second agent instruction file still fails.
  'agents-md': (kinds, item) => [
    ...(read('CLAUDE.md') === null ? notApplicable(item, 'CLAUDE.md') : []),
    ...(read('CLAUDE.md') !== null && read('CLAUDE.md').trim() !== '@AGENTS.md' ? ['CLAUDE.md is not exactly @AGENTS.md'] : []),
    ...(read('CLAUDE.md') !== null && read('AGENTS.md') === null ? ['CLAUDE.md points at an AGENTS.md that is absent'] : []),
    ...files.filter((f) => /(^|\/)(copilot-instructions\.md|GEMINI\.md)$|(^|\/)\.cursor\/rules/.test(f)).map((f) => `${f} is a second agent instruction file`),
  ],
  'agents-md-size': (kinds, item) => {
    const t = read('AGENTS.md');
    if (t === null) return notApplicable(item, 'AGENTS.md');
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
  // Each per-tool file and the README's install section changed by one newline must be named by
  // the generator's --check; one it does not name is written by hand.
  'generated-from-one-source': (kinds, item) => {
    const perTool = files.filter((f) => (item.perTool ?? []).some((p) => new RegExp(p).test(f)));
    const readme = read('README.md') ?? '';
    const open = readme.indexOf(INSTALL_OPEN);
    const close = open === -1 ? -1 : readme.indexOf(INSTALL_CLOSE, open + INSTALL_OPEN.length);
    const out = generatorCheck((dir) => {
      for (const f of perTool) appendFileSync(join(dir, f), '\n');
      if (close !== -1) writeFileSync(join(dir, 'README.md'), `${readme.slice(0, close)}\n${readme.slice(close)}`);
    });
    return [
      ...(close === -1 ? [`README.md has no install section between ${INSTALL_OPEN} and ${INSTALL_CLOSE}`] : []),
      ...(out === null ? [`${GENERATOR} is absent`] : [
        ...perTool.filter((f) => !named(out, f)).map((f) => `${f} is written by hand: ${GENERATOR} --check does not name it once it changes`),
        ...(close !== -1 && !named(out, 'README.md') ? [`README.md install section is written by hand: ${GENERATOR} --check does not name it once it changes`] : []),
      ]),
      ...generatorGate(),
    ];
  },
  // The version moved up one patch in its source must be named in every other file carrying it. A
  // record of past runs, each line a run bound to the version it tested, carries old versions as
  // history, never as where the version is set: the inventory's records list declares each, with
  // why, and those files are skipped here, noted with the reason.
  'one-version': (kinds, item) => {
    const src = item.versionSource;
    let old;
    try { old = JSON.parse(read(src)).version; } catch { old = undefined; }
    if (typeof old !== 'string' || !/^\d+\.\d+\.\d+$/.test(old)) return [`${src} holds no version`];
    const next = old.replace(/\d+$/, (n) => String(Number(n) + 1));
    const carries = new RegExp(`(?<![\\d.])${esc(old)}(?!\\d|\\.\\d)`);
    const out = generatorCheck((dir) => writeFileSync(join(dir, src), read(src).replace(new RegExp(`("version"\\s*:\\s*")${esc(old)}"`), `$1${next}"`)));
    if (out === null) return [`${GENERATOR} is absent`];
    const { skipped, wrong } = pastRuns(item, src, out);
    const carriers = files.filter((f) => f !== src && !/(^|\/)package(-lock)?\.json$/.test(f) && !skipped.has(f)).flatMap((f) => {
      const b = readFileSync(join(ROOT, f));
      const n = b.includes(0) ? -1 : b.toString('utf8').split('\n').findIndex((l) => carries.test(l));
      return n === -1 ? [] : [{ f, n: n + 1 }];
    });
    return [...wrong, ...carriers.filter(({ f }) => !named(out, f)).map(({ f, n }) => `${f}:${n} carries the version ${old}, and ${GENERATOR} --check does not name it once ${src} moves to ${next}`)];
  },
  'install-guides': () => eachGuide((tool, f, g, m) => [
    ...['Install', 'Sign in', 'Update', 'Remove'].filter((h) => sectionOf(g, h) === null).map((h) => `${f} has no "## ${h}" section`),
    ...m.tools.filter((o) => o.id !== tool.id).flatMap((o) => commandsOf(m, o).filter((c) => !commandsOf(m, tool).includes(c) && g.includes(c)).map((c) => `${f} holds ${o.id}'s command: ${c}`)),
  ]),
  'docs-agree': () => {
    if (read('README.md') === null) return absent('README.md');
    const docs = files.filter((f) => f === 'README.md' || (/^docs\//.test(f) && f.endsWith('.md')));
    const manifests = files.filter((f) => MANIFEST.test(f));
    const addresses = new Map();
    for (const f of [...docs, ...manifests]) (read(f) ?? '').split('\n').forEach((l, i) => { for (const [a] of l.matchAll(MCP_ADDRESS)) if (!addresses.has(a)) addresses.set(a, `${f}:${i + 1}`); });
    const versions = new Map();
    const bad = [];
    const walk = (f, o) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === 'version' && typeof v === 'string' && !versions.has(v)) versions.set(v, f); walk(f, v); } };
    for (const f of manifests) { try { walk(f, JSON.parse(read(f))); } catch { bad.push(`${f} is not JSON`); } }
    const tracked = (p) => files.includes(p) || files.some((f) => f.startsWith(p.endsWith('/') ? p : `${p}/`));
    const links = prose(read('README.md') ?? '').flatMap((l, i) => [...l.matchAll(/\]\(\s*<?(?:\.\/)?(docs\/[^)\s>#?]*)/g)].map((m) => ({ n: i + 1, p: m[1] })));
    return [
      ...bad,
      ...(addresses.size > 1 ? [...addresses].map(([a, at]) => `${at} gives the MCP address ${a}`) : []),
      ...(versions.size > 1 ? [...versions].map(([v, f]) => `${f} gives the version ${v}`) : []),
      ...links.filter(({ p }) => !tracked(p)).map(({ n, p }) => `README.md:${n} links to ${p}, which is no tracked file`),
    ];
  },
  'decision-records': () => {
    const records = files.filter((f) => /^docs\/decisions\/[^/]+\.md$/.test(f) && !/\/(README|index)\.md$/i.test(f));
    const numbers = new Map();
    return [
      ...(records.length ? [] : ['docs/decisions/ holds no decision record']),
      ...records.flatMap((f) => {
        const n = /^docs\/decisions\/(\d{4})-[\w.-]+\.md$/.exec(f)?.[1];
        if (!n) return [`${f} is not named NNNN-title.md`];
        const twice = numbers.has(n) ? [`${f} repeats the number of ${numbers.get(n)}`] : [];
        numbers.set(n, numbers.get(n) ?? f);
        const heads = prose(read(f)).filter((l) => /^#{1,6}\s/.test(l)).map((l) => l.replace(/^#+\s+/, '').trim().toLowerCase());
        return [...twice, ...['Context and Problem Statement', 'Considered Options', 'Decision Outcome'].filter((s) => !heads.includes(s.toLowerCase())).map((s) => `${f} has no ${s} section`)];
      }),
      ...(/\]\(\s*(\.\/)?docs\/decisions\//.test(read('AGENTS.md') ?? '') ? [] : ['AGENTS.md does not link docs/decisions/']),
    ];
  },
  // Each complete route is one step, and the tool's guide holds it in its Install section.
  'one-step-install': () => {
    const m = toolsManifest();
    if (!m) return ['tools.manifest.json is absent or not JSON'];
    if (!Array.isArray(m.tools) || !m.tools.length) return ['tools.manifest.json lists no tool'];
    return m.tools.flatMap((tool) => {
      const routes = routesOf(m, tool);
      if (!routes.length) return [`tools.manifest.json gives ${tool.id} no install route`];
      const g = read(guideOf(tool.id));
      const install = g === null ? null : sectionOf(g, 'Install') ?? '';
      return [
        ...routes.filter((r) => r.steps.length !== 1).map((r) => `tools.manifest.json gives ${tool.id} a ${r.name} of ${r.steps.length} steps, not one`),
        ...(install === null ? [`${guideOf(tool.id)} is absent, so no guide holds ${tool.id}'s install`] : routes.filter((r) => r.steps.length === 1)
          .filter((r) => !(typeof stepWords(r.steps[0]) === 'string' && stepWords(r.steps[0]) && install.includes(stepWords(r.steps[0]))))
          .map((r) => `${guideOf(tool.id)} does not hold ${tool.id}'s ${r.name} step in its Install section: ${stepWords(r.steps[0])}`)),
      ];
    });
  },
  'guide-updates': () => eachGuide((tool, f, g) => {
    const u = sectionOf(g, 'Update');
    if (u === null) return [`${f} has no "## Update" section`];
    const said = mdProse(u).join(' ').split(/(?<=[.!?])\s+/).find((s) => /\b(on (its|their) own|automatically|by (itself|themselves))\b/i.test(s));
    if (!said) return [`${f} does not say in its Update section whether updates arrive on their own`];
    if (!/\b(not|never|no)\b|n't\b/i.test(said)) return [];
    return /`[^`\n]+`|\*\*[^*\n]+\*\*|^\s{0,3}(```|~~~)/m.test(u) ? [] : [`${f} says updates do not arrive on their own and names no action that turns them on`];
  }),
  // A command in a fenced block or a code span, or a prose step, that copies a file.
  'no-hand-copy': () => (read('README.md') === null ? absent('README.md') : files.filter((f) => f === 'README.md' || /^docs\/install(\.md|\/[^/]+\.md)$/.test(f)).flatMap((f) => {
    const t = read(f) ?? '';
    const plain = prose(t);
    return t.split('\n').flatMap((l, i) => {
      const code = plain[i] === l ? [...l.matchAll(/`([^`]+)`/g)].map((m) => m[1]).join('\n') : l;
      return /(^|[\s;&|(])(cp|copy|Copy-Item)\s/m.test(code) || /\bcopy\s+(this|the|that|these)\s+(\S+\s+)?files?\b/i.test(plain[i])
        ? [`${f}:${i + 1} asks for a file copied by hand`] : [];
    });
  })),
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
  // The limit: a name is found only by the leak check, and only when the organisation's keyed list
  // holds it; a real person's name with no member-id field, address or phone beside it passes, since
  // no check can tell from the text whether a person is real.
  'no-personal-data': () => [
    ...files.filter((f) => !LOCK.test(f)).flatMap((f) => matchTexts(personal, decodings(readFileSync(join(ROOT, f))).texts, f).map(holds)),
    ...leakCheck(),
  ],
  // Every blob reachable from any ref, a merge's own resolution included; commit messages, author
  // fields and tag messages are not read. A lock file is skipped here as in the files above: the
  // package manager writes it, and npm writes GitHub's ssh address into it for every GitHub-hosted
  // dependency. The leak check still reads lock files, history included.
  'no-personal-data-in-history': () => {
    let blobs;
    try { blobs = readHistory(ROOT); } catch (e) { return [e.message === SHALLOW ? SHALLOW : 'the history could not be read', ...leakCheck()]; }
    return [
      ...blobs.filter((b) => !LOCK.test(b.path)).flatMap((b) => (b.texts ? matchTexts(personal, b.texts, b.path).map((f) => `${holds(f)} (commit ${commitOf(ROOT, b.blob) ?? 'unknown'})`) : [`${b.path}: git could not give its blob`])),
      ...leakCheck(),
    ];
  },
  'no-internal-disclosures': () => files.filter((f) => !LOCK.test(f) && !TESTS.test(f)).flatMap((f) => {
    const t = readFileSync(join(ROOT, f)).toString('utf8');
    const found = t.split('\n').flatMap((l, i) => (HOME_PATH.test(l) ? [`${f}:${i + 1} names a home folder`] : []));
    if (f.endsWith('.md')) mdProse(t).forEach((l, i) => { for (const [what, re] of DISCLOSED) if (re.test(l)) found.push(`${f}:${i + 1} names ${what}`); });
    return found;
  }),
  // Every file and folder name against the keyed machinery phrases, the segment printed hidden.
  'no-internal-code': () => {
    const m = machinery();
    return files.flatMap((f) => [...new Set(m.names(f).map((x) => x.hash))].map((h) => `${m.hide(f)}: a machinery phrase in its file or folder name (hash ${h})`));
  },
  // A test file counts as run only when a JUnit report has a test of it that ran.
  'every-test-runs': () => {
    const { inv, problems } = inventory();
    if (!inv) return problems;
    const { ran, unread, junit } = reports();
    const missing = files.filter((f) => inGlobs(inv.tests, f) && !ran.has(f));
    const outside = files.filter((f) => /\.test\.[^/]*$/.test(f) && !inGlobs(inv.tests, f)).map((f) => `${f} is a test file outside the tests of ${INVENTORY_NAME}`);
    // With no JUnit report read at all, whether a test file ran is unknown, and an unknown fails.
    if (!junit && missing.length) return [`whether ${missing.length} test file(s) ran is unknown, and an unknown is never a pass: ${unread ?? `no runner report was read: ${opt.reports} holds no JUnit report`}`, ...outside];
    return [...missing.map((f) => `${f} ran no test in any JUnit report: no runner reported it, or every test in it skipped`), ...outside];
  },
  // A runtime file counts as tested only when an LCOV report covers a line of it; one whose inventory
  // entry declares report null, naming the runner that writes none, is never called tested, and
  // leaves the item unknown; one declared so with no runner named fails.
  'every-file-tested': (kinds, item) => {
    const { inv, problems } = inventory();
    if (!inv) return problems;
    const { covered, unread } = reports();
    for (const o of inv.outside) note(item.id, `held out: ${o.glob}: ${o.reason ?? 'no reason given'}`);
    const found = inv.outside.filter((o) => typeof o.reason !== 'string' || !o.reason.trim()).map((o) => `${INVENTORY_NAME} holds out ${o.glob} with no reason`);
    const none = [];
    // A held-out file is held out even where a runtime glob also takes it in; its reason is printed.
    for (const f of files.filter((x) => CODE.test(x) && !inGlobs(inv.tests, x) && !inGlobs(inv.outside.map((o) => o.glob), x))) {
      const r = inv.runtime.find((x) => globRe(x.glob).test(f));
      if (!r) found.push(`${f} is a code file on neither the runtime list nor the held-out list of ${INVENTORY_NAME}`);
      else if (r.report === null && typeof r.runner === 'string' && r.runner.trim()) none.push(f);
      else if (r.report === null) found.push(`${f} has no coverage report, and its runtime entry ${r.glob} names no runner to say why none can reach it`);
      else if (!covered.has(f)) found.push(`${f} is at zero: no line of it is covered in any LCOV report`);
    }
    if (found.some((p) => / is at zero: /.test(p)) && unread) note(item.id, unread);
    if (none.length) unknowns.set(item.id, `no coverage report for its runner: ${none.join(', ')}`);
    return found;
  },
  // The workflow runs Scorecard on every change to main and every branch protection change, keeps
  // its SARIF, then refuses on the gate's four checks; the weekly run is one of the organisation's scheduled readings.
  'scorecard-workflow': () => (workflows().some(({ wf }) => {
    const on = triggers(wf);
    const push = isMap(wf.on) ? wf.on.push : undefined;
    const toMain = on.includes('push') && (!isMap(push) || push.branches === undefined || [].concat(push.branches).includes('main'));
    return toMain && on.includes('branch_protection_rule') && Object.values(wf.jobs ?? {}).some((j) => {
      if (set(j?.['continue-on-error'])) return false;
      const steps = j?.steps ?? [];
      const sc = steps.findIndex((s) => SCORECARD.test(String(s?.uses ?? '')));
      const up = sc === -1 ? -1 : steps.findIndex((s, n) => n > sc && UPLOAD.test(String(s?.uses ?? '')));
      return up !== -1 && steps.some((s, n) => n > up && GATE.test(String(s?.uses ?? '')) && !set(s['continue-on-error']));
    });
  }) ? [] : ['no workflow runs ossf/scorecard-action pinned by its full commit on push to main and branch_protection_rule, uploads its SARIF, then runs the Scorecard gate (./scorecard-gate or dazzer-io/.github/scorecard-gate@<full commit>) with no continue-on-error']),
  'org-defaults': () => [
    ...['SECURITY.md', 'CONTRIBUTING.md'].filter((n) => !first(n, `.github/${n}`, `docs/${n}`)).map((n) => `no ${n}`),
    ...(files.some((f) => /^\.github\/ISSUE_TEMPLATE\/(?!config\.)[^/]+\.ya?ml$/.test(f)) ? [] : ['no issue form in .github/ISSUE_TEMPLATE']),
    ...(files.some((f) => /^(\.github\/|docs\/)?(pull_request_template\.md|PULL_REQUEST_TEMPLATE\/)/i.test(f)) ? [] : ['no pull request template']),
  ],
};

const items = JSON.parse(readFileSync(ITEMS, 'utf8'));
// The items read under the key, in the keyed run alone.
const keyedItem = (it) => ['no-internal-code', 'readme-no-internal-words', 'agents-md-no-internal-words'].includes(it?.reader?.replace(/^file:/, ''));
// The checklist action, by this repository's own folder or pinned by its full commit.
const CHECKLIST = /^(?:\.\/checklist|dazzer-io\/\.github\/checklist@[0-9a-f]{40})$/;
const expr = (v, re) => re.exec(String(v ?? '').trim())?.slice(1);
// Why the full run cannot carry the keyed states from its caller's wiring, or null when it can.
const keyedWiring = () => {
  const f = /^[^/]+\/[^/]+\/(\.github\/workflows\/[^/@]+\.ya?ml)@/.exec(process.env.GITHUB_WORKFLOW_REF ?? '')?.[1];
  const id = process.env.GITHUB_JOB ?? '';
  if (!f || !id) return 'GITHUB_WORKFLOW_REF and GITHUB_JOB, which GitHub sets for every step, name no calling workflow and job';
  const wf = yamlOf(f);
  const job = isMap(wf?.jobs) ? wf.jobs[id] : undefined;
  if (!isMap(job)) return `the calling workflow ${f} cannot be read from the checkout with a job ${id}`;
  const steps = (Array.isArray(job.steps) ? job.steps : []).filter((s) => CHECKLIST.test(String(s?.uses ?? '')) && s?.with?.mode !== 'keyed');
  if (!steps.length) return `job ${id} of ${f} runs no full checklist step`;
  for (const s of steps) {
    const [k] = expr(s.with?.['keyed-result'], /^\$\{\{\s*needs\.([\w-]+)\.result\s*\}\}$/) ?? [];
    const [k2, o] = expr(s.with?.['keyed-states'], /^\$\{\{\s*needs\.([\w-]+)\.outputs\.([\w-]+)\s*\}\}$/) ?? [];
    if (!k || k2 !== k) return `job ${id} of ${f} hands its checklist step keyed-result ${JSON.stringify(s.with?.['keyed-result'] ?? '')} and keyed-states ${JSON.stringify(s.with?.['keyed-states'] ?? '')}, not one keyed job's needs.<job>.result and needs.<job>.outputs.<name>`;
    if (![].concat(job.needs ?? []).includes(k)) return `job ${id} of ${f} does not need ${k}, the job it takes the keyed result from`;
    const keyed = isMap(wf.jobs[k]) ? wf.jobs[k] : {};
    const [sid] = expr(keyed.outputs?.[o], /^\$\{\{\s*steps\.([\w-]+)\.outputs\.keyed-states\s*\}\}$/) ?? [];
    const step = sid && (Array.isArray(keyed.steps) ? keyed.steps : []).find((x) => x?.id === sid);
    if (!step || !CHECKLIST.test(String(step.uses ?? '')) || step.with?.mode !== 'keyed') return `job ${k} of ${f} does not hand on as ${o} the keyed-states of a checklist step run with mode: keyed`;
  }
  return null;
};
const unwired = opt.keyed ? null : keyedWiring();
// What the keyed run read of its items, carried to the full run as "id=state id=state".
const CARRIED = ['pass', 'fail', 'waiting', 'n/a'];
const carried = new Map();
let uncarried = null;
if (!opt.keyed) {
  const pairs = (opt['keyed-states'] ?? '').split(' ').filter(Boolean).map((p) => p.split('='));
  const ids = items.filter(keyedItem).map((it) => it.id);
  if (!pairs.length) uncarried = 'no keyed states were handed (--keyed-states, the action\'s keyed-states input)';
  else if (pairs.some(([id, state, ...rest]) => rest.length || !ids.includes(id) || !CARRIED.includes(state)) || new Set(pairs.map(([id]) => id)).size < pairs.length) {
    uncarried = `the keyed states handed cannot be read: ${opt['keyed-states']}`;
  } else for (const [id, state] of pairs) carried.set(id, state);
}
// Each item's state as printed, by id: the keyed run carries its own to the full run.
const readAs = new Map();
// A waiting entry, or the list itself, is judged by the run that reads its item.
const picked = (id) => Boolean(opt.keyed) === keyedItem(items.find((it) => it.id === id));
const kinds = opt.kind ? opt.kind.split(',').map((k) => k.trim()).filter(Boolean)
  : [...(has('profile/README.md') ? ['org-home'] : []), ...(has('plugins') || has('.claude-plugin') ? ['plugin'] : [])];
console.log(data(`checklist: reading ${ROOT} as ${kinds.join(' and ') || 'a repository of no named kind'}`));

// The waiting list: what the checked repository says waits, and what waiting.json here authorises.
const WAITING = '.github/checklist-waiting.json';
const AUTHORISED = 'dazzer-io/.github checklist/waiting.json';
const authorised = JSON.parse(readFileSync(new URL('waiting.json', import.meta.url), 'utf8'))[opt.repo ?? ''] ?? [];
const refused = new Map();
const refuse = (id, why) => refused.set(id, [...(refused.get(id) ?? []), why]);
const waits = new Map();
let listed = [];
if (read(WAITING) !== null) {
  try { listed = JSON.parse(read(WAITING)); } catch { listed = null; }
  if (!Array.isArray(listed)) { refuse('waiting', `${WAITING} is not a JSON array of { id, owner, reason }`); listed = []; }
}
const readable = (it) => it?.state === 'on' && it.reader.startsWith('file:') && (it.repos === 'all' || it.repos.some((k) => kinds.includes(k)));
const pairs = new Set();
listed.forEach((e, n) => {
  const id = typeof e?.id === 'string' && e.id ? e.id : `waiting[${n}]`;
  const owner = typeof e?.owner === 'string' ? e.owner.trim() : '';
  const why = [];
  if (!opt.repo) why.push('no --repo was given, so no waiting entry can be authorised');
  if (e?.files !== undefined) why.push(`files are set in ${AUTHORISED}, never by the repository`);
  if (!owner || typeof e?.reason !== 'string' || !e.reason.trim()) why.push('the entry names no owner or no reason');
  if (pairs.has(`${id}\n${owner}`)) why.push(`${id} waiting on ${owner} is listed twice`);
  pairs.add(`${id}\n${owner}`);
  const allowed = authorised.find((a) => a.id === id && a.owner === owner);
  if (opt.repo && owner && !allowed) why.push(`${id} waiting on ${owner} is not authorised in ${AUTHORISED} for ${opt.repo}`);
  if (!readable(items.find((it) => it.id === id))) why.push(`${id} is not an item on, read from a file, for this kind of repository`);
  if (why.length) { for (const w of why) refuse(id, w); return; }
  waits.set(id, [...(waits.get(id) ?? []), { owner, reason: e.reason.trim(), files: allowed.files }]);
});
// A problem names its file first: "path", "path:line" or "path ...".
const fileOf = (p) => /^(\S+?)(?::\d+)?(?:\s|$)/.exec(p)?.[1] ?? '';
const covers = (entries, problem) => entries.some((e) => e.files.some((f) => (f.endsWith('/') ? fileOf(problem).startsWith(f) : fileOf(problem) === f)));

const failed = [];
let on = 0;
let waiting = 0;
let unknown = 0;
const say = (state, id, head, lines) => (readAs.set(String(id).split(' ')[0], state), console.log(`${state.padEnd(9)} ${data(id)}: ${data(head)}${lines.map((p) => `\n            ${data(p)}`).join('')}`));
for (const it of items) {
  if (opt.keyed && !keyedItem(it)) continue;
  const name = it.reader.startsWith('file:') ? it.reader.slice(5) : null;
  if (it.repos !== 'all' && !it.repos.some((k) => kinds.includes(k))) { console.log(`n/a       ${it.id}: for ${it.repos.join(', ')} repositories`); continue; }
  if (it.state !== 'on') { console.log(`${it.state.padEnd(9)} ${it.id}: ${it.reason}`); continue; }
  // The keyed run's own job result gates these three here, anything but success failing them; on
  // success each is printed and counted as the keyed run read it, an uncarried state failing.
  if (!opt.keyed && keyedItem(it)) {
    const state = opt['keyed-result'] === 'success' && !unwired ? carried.get(it.id) : undefined;
    if (state === 'n/a') { say('n/a', it.id, 'read by the keyed run (mode: keyed, in a job of its own): the rule has nothing to apply to here', []); continue; }
    on += 1;
    if (state === 'pass') { say('pass', it.id, 'read by the keyed run (mode: keyed, in a job of its own), whose result is success', []); continue; }
    if (state === 'waiting') { waiting += 1; say('waiting', it.id, 'read by the keyed run (mode: keyed, in a job of its own), which reads it waiting', []); continue; }
    failed.push(it.id);
    say('fail', it.id, it.rule, [opt['keyed-result'] !== 'success' ? (opt['keyed-result'] ? `the keyed run did not pass: its result is ${opt['keyed-result']}`
      : 'no keyed run result was handed (--keyed-result, the action\'s keyed-result input): read it with mode: keyed in a job of its own, and hand this run that job\'s result')
      : unwired ? `the keyed wiring could not be read, so nothing the keyed run read is carried: ${unwired}`
      : state === 'fail' ? 'the keyed run read it fail'
        : `what the keyed run read is unknown, and an unknown is never a pass: ${uncarried ?? `the keyed states handed hold none for ${it.id}`}`]);
    continue;
  }
  if (!name) {
    const by = it.reader === 'judgment' ? 'read by a blind cold reader, not by this checklist'
      : it.id === 'OR7' ? 'passes when every supply-chain item passes here' : "read by the organisation's scheduled readings, not by this checklist";
    console.log(`${it.reader.padEnd(9)} ${it.id}: ${by}`);
    continue;
  }
  on += 1;
  let problems;
  // An on item with no reader written fails: it is never a silent pass.
  try { problems = READERS[name] ? READERS[name](kinds, it) : [`no reader is named ${name}`]; } catch (e) { problems = [`the reader ${name} could not read: ${e.message}`]; }
  const noted = [...(notes.get(it.id) ?? []).map((n) => `note: ${n}`), ...(problems.length && unknowns.has(it.id) ? [`unknown: ${unknowns.get(it.id)}`] : [])];
  const entries = waits.get(it.id) ?? [];
  const against = refused.get(it.id) ?? [];
  refused.delete(it.id);
  if (!problems.length && entries.length) against.push(`${it.id} passes; remove it from ${WAITING}`);
  if (!problems.length && !against.length && inapplicable.has(it.id)) { on -= 1; say('n/a', it.id, inapplicable.get(it.id), noted); continue; }
  if (!against.length && entries.length && problems.every((p) => covers(entries, p))) {
    waiting += 1;
    for (const e of entries) say('waiting', it.id, `waiting on ${e.owner}: ${e.reason}`, [...problems, ...noted]);
    continue;
  }
  if (!problems.length && !against.length && unknowns.has(it.id)) { unknown += 1; say('unknown', it.id, unknowns.get(it.id), noted); continue; }
  if (!problems.length && !against.length) { say('pass', `${it.id}${READS[name] ? ` (read here: ${READS[name]})` : ''}`, it.rule, noted); continue; }
  failed.push(it.id);
  say('fail', it.id, it.rule, [...problems, ...against, ...noted]);
}
// Entries for items this run did not read, and a list that could not be read at all.
for (const [id, why] of refused) { if (!picked(id)) continue; failed.push(id); say('fail', id, `a waiting entry ${WAITING} lists is refused`, why); }
const passed = on - waiting - unknown - failed.filter((id) => readable(items.find((it) => it.id === id))).length;
// The keyed run's own reading of its items, for the full run to carry.
if (opt.keyed && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `states=${[...readAs].filter(([id]) => keyedItem(items.find((it) => it.id === id))).map(([id, state]) => `${id}=${state}`).join(' ')}\n`);
console.log(`checklist: ${passed} of ${on}${waiting ? `, ${waiting} waiting` : ''}${unknown ? `, ${unknown} unknown` : ''}`);
if (failed.length) {
  console.log(`::error title=Checklist::${failed.length} required item(s) fail: ${data(failed.join(', '))}`);
  process.exitCode = 1;
}
