// The shared CodeQL scan, .github/workflows/codeql.yml: the one code scan every dazzer-io
// repository calls, in place of a copy of its own. This test pins what it
// scans and what it may hold, so a weakened scan goes red here, and a red line here shows up in
// the change's diff beside the workflow's:
//
//   - it is started only by workflow_call, taking one input, languages, a JSON list as a string,
//     and the analysis's first step, a guard written exactly as GUARD below and run here under
//     bash, takes only actions, javascript-typescript and python: a later language
//     joins by its own decision;
//   - no line outside a block's body holds a backslash inside a double-quoted value, where YAML
//     decodes an escape, so a secret or a setting cannot be spelled past the rules below;
//   - it declares no secret and reads none: no line GitHub reads holds the word secrets, so a
//     secrets: key, a secrets. or secrets[ read and the whole context (toJSON(secrets)) are all
//     refused, a line starting with # inside a | or > block among the lines read, since GitHub
//     evaluates an expression there;
//   - it reads four settings, SCAN_QUEUE_RUNNER_8, SCAN_RUNNER_8, SCAN_QUEUE_RUNNER_2 and
//     SCAN_RUNNER_2, as the analysis job's machine and nowhere else, written exactly SCAN below:
//     javascript-typescript on the 8-core scan set, every other language on the 2-core set, a
//     merge-queue run (merge_group) on the queue's set of that size first, an empty queue setting
//     falling through to today's machine, an empty SCAN_RUNNER_8 falling through to the 2-core set
//     and all empty keeping it on GitHub's computers; machineFor evaluates it for every language,
//     both kinds of run and every setting left empty. A test below reads this file
//     and the shared security scan and refuses any runs-on a merge_group run reaches that reads a
//     SCAN_RUNNER_<N> without SCAN_QUEUE_RUNNER_<N> first. A called workflow reads its caller's variables (docs.github.com,
//     Variables reference: "For reusable workflows, the variables from the caller workflow's
//     repository are used."), so the setting resolves as the calling repository sees it;
//   - its top holds exactly name, on, permissions ({}, no token) and jobs; each job holds exactly
//     the keys it holds today; each action step holds exactly name, uses and with, and each script
//     step (the guard and the final check's) exactly name, env and run, each upload step exactly
//     name, if, uses and with, its script a literal |
//     block pinned whole and run here under bash; each step's with: holds exactly its inputs, the
//     output and results paths by value; so a key this test does not name (an env:, defaults:,
//     concurrency:, environment:, if: or continue-on-error:, a download's github-token or run-id)
//     is refused, and a > block is read folded, as GitHub reads it;
//   - its four jobs, find, analyze, upload and complete, line for line where it matters: find runs
//     on a push to the default branch alone, on GitHub's ubuntu-latest, holding actions: read and
//     contents: read and nothing more, refuses an empty job.workflow_repository or job.workflow_sha
//     (run here under bash), fetches the codeql folder alone at that commit and runs
//     codeql/reuse.mjs, giving its output run as the job's (test/codeql-reuse.test.mjs runs the
//     script); no job but upload holds a write; analyze, skipped only when find named a run, holds
//     contents: read and actions: read and nothing more, runs one language per matrix entry, read
//     from the input, and runs the guard, the trusted-publisher step and then exactly four steps (a
//     checkout of one commit keeping no credential, CodeQL's init with build-mode none, the
//     security-extended suite and an inline config, CONFIG below, holding paths-ignore alone, so
//     test files are left out and production code is read with the same queries,
//     analyze with upload: never and the category /language:<language>,
//     and the results kept as an artifact); upload, one job named Upload CodeQL results (one
//     fixed name) and no matrix, runs on GitHub's own ubuntu-latest, written as
//     a literal label, is the only job holding security-events: write (which keeps the write
//     off our own machines), runs only when every language's analysis succeeded
//     or was skipped because find named a run, so a partial scan never passes, checks nothing out,
//     and for each language the guard takes, in turn and only when the caller names it, fetches
//     that language's results by name, from the run find named with the run's own token or else
//     from this run with no token, into a folder of its own and hands
//     them to code scanning under the category /language:<language> and the matrix
//     {"language":"<language>"}, the environment its analyses are stored under, so for every list a caller
//     may name, each named language is sent once under its own category; complete, named CodeQL
//     complete whatever languages
//     a caller names, runs always after the three on GitHub's ubuntu-latest holding contents: read
//     and security-events: read alone, and its first script, taking the two results and find's run
//     through env alone and holding no ${{ }}, passes only when both succeeded, or the analysis was
//     skipped for a run find named and the upload succeeded: the one check a caller requires;
//     then it refuses an empty job.workflow_repository or job.workflow_sha (run here under bash),
//     fetches the codeql folder alone at that commit with the run's own token, keeping no
//     credential, and runs codeql/decide.mjs with the run's own token (github.token);
//   - codeql/decide.mjs, run here as the job runs it against a stand-in code-scanning API on this
//     machine (nothing reaches the network), fails on a serious alert (security severity high or
//     critical, or severity error) open on the judged ref and not on its base, naming it, and
//     passes on one already open on the base and on a new warning; it reads a pull request's
//     merge ref against its base branch and a merge-queue copy's gh-readonly-queue ref against
//     the queue's base, follows every next page, and fails closed on an answer it cannot read, a
//     broken next link, and a ref with no analysis;
//   - every action is pinned by commit, and CodeQL's three actions share one, whichever
//     the scan names: it is a robot's to move, so none is typed here;
//   - dazzer-io is a trusted publisher for the analysis of actions alone:
//     the analysis's second step, before the checkout, written exactly as TRUST below, runs only
//     when the language is actions (if: ACTIONS_ONLY), holds exactly name, if and run, so it is
//     handed no token and no input, and its script holds no ${{ }} and no token. Run here under
//     bash with a stand-in home and an empty working folder, over a leftover file planted where it
//     writes, it leaves exactly two files there and nothing anywhere else: the model pack
//     shared-scan/trusted-publishers in CodeQL's package cache (~/.codeql/packages/<scope>/<name>/
//     <version>; its scope is a CodeQL pack scope, not the organisation's name, since the pack is
//     no GitHub project and no workflow line names a project by hand), library: true, extension target codeql/actions-all, and one data extension adding
//     the one row ["dazzer-io"] to trustedActionsOwnerDataModel, the list actions/unpinned-tag reads.
//     Its script's lines sit at one indent, so the script run here is the one GitHub runs. The
//     analyze step's env holds exactly CODEQL_ACTION_EXTRA_OPTIONS, EXTRA_OPTIONS below, which
//     gives database run-queries (github/codeql-action v4.39.3 src/codeql.ts:779-790) the options
//     OPTION_FOR pins by their exact text: --model-packs naming that pack for actions, and
//     --no-database-extension-packs for every language; and no line names
//     --additional-packs, which the action passes itself for a pull request's diff-informed
//     analysis (src/analyze.ts:468-469, 515).
//
// This test reads the file with the yaml package's parseDocument, its failsafe schema
// reading every value as the text written, and refuses a file yaml finds a fault in (a key written
// twice in one mapping, a quote never closed) in yaml's words. The kept cases at the end plant into the real file's text at least
// one fault for every refusal judgeShared makes, each named for the part it plants into, and each
// must be refused with that refusal's words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { LineCounter, parseDocument, visit } from 'yaml';

const FILE = fileURLToPath(new URL('../.github/workflows/codeql.yml', import.meta.url));
const WHERE = '.github/workflows/codeql.yml';
// The analysis's machine: javascript-typescript on the 8-core scan set, every other language on
// the 2-core set, a merge-queue run on the queue's set first, and an empty setting falling through
// to the next, all empty to GitHub's. A queue machine is never taken back mid-run, and a failed
// required check throws the change out of the queue, where a rerun cannot keep it.
const SCAN = "${{ matrix.language == 'javascript-typescript' && github.event_name == 'merge_group' && vars.SCAN_QUEUE_RUNNER_8 || matrix.language == 'javascript-typescript' && vars.SCAN_RUNNER_8 || github.event_name == 'merge_group' && vars.SCAN_QUEUE_RUNNER_2 || vars.SCAN_RUNNER_2 || 'ubuntu-latest' }}";
// The 2-core text every language ran on before; only the javascript analysis moves off it.
const SCAN_2 = "${{ vars.SCAN_RUNNER_2 || 'ubuntu-latest' }}";
// The shared security scan's machine, every job: the queue's 2-core set first on merge_group.
const SCAN_QUEUE_2 = "${{ github.event_name == 'merge_group' && vars.SCAN_QUEUE_RUNNER_2 || vars.SCAN_RUNNER_2 || 'ubuntu-latest' }}";
const SETTINGS = ['SCAN_QUEUE_RUNNER_8', 'SCAN_RUNNER_8', 'SCAN_QUEUE_RUNNER_2', 'SCAN_RUNNER_2'];
const SETTINGS_SAID = `${SETTINGS.slice(0, -1).join(', ')} and ${SETTINGS.at(-1)}`;
function escaped(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
const LANGUAGES = '${{ fromJSON(inputs.languages) }}';
const LANGUAGE = '${{ matrix.language }}';
const CATEGORY = '/language:${{ matrix.language }}';
const ARTIFACT = 'codeql-sarif-${{ matrix.language }}';
const CODEQL = 'github/codeql-action/';
// The output and the results' path, by value: analyze writes there, upload-artifact keeps it,
// download-artifact fetches into it and upload-sarif sends it.
const RESULTS = '${{ runner.temp }}/codeql-results';
const SARIF = '${{ runner.temp }}/codeql-sarif';
// The languages the scan takes: those whose build mode none is known to run no build tool. Any other is refused by the analysis's first step.
const ALLOWED = ['actions', 'javascript-typescript', 'python'];
// Languages and spellings the guard must refuse, beside every one it takes.
const OTHERS = ['go', 'csharp', 'java-kotlin', 'swift', 'c-cpp', 'ruby', 'rust', 'Python', 'python ', ' actions', 'actions|python', '*', ''];
// The guard's script as GitHub reads its | block.
const GUARD = [
  'case "$LANGUAGE" in',
  '  actions | javascript-typescript | python) ;;',
  '  *)',
  '    echo "::error::This scan takes only actions, javascript-typescript and python."',
  '    exit 1',
  '    ;;',
  'esac',
  '',
].join('\n');
// What the guard does with `language`: its exit status under bash, as GitHub runs a run: step.
const guardStatus = (script, language) => spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
  env: { PATH: process.env.PATH, LANGUAGE: language }, stdio: 'ignore',
}).status;

// The final job's script, as GitHub reads its | block, and what it does with the
// two jobs' results: its exit status under bash.
const COMPLETE = [
  'if [ "$ANALYZE" = success ] && [ "$UPLOAD" = success ]; then',
  '  echo "Every language was analysed and uploaded."',
  '  exit 0',
  'fi',
  'if [ "$ANALYZE" = skipped ] && [ -n "$REUSED" ] && [ "$UPLOAD" = success ]; then',
  '  echo "Every language\'s analysis of this commit was reused from queued run $REUSED and uploaded."',
  '  exit 0',
  'fi',
  'echo "::error::The scan is not complete: analysis $ANALYZE, upload $UPLOAD."',
  'exit 1',
  '',
].join('\n');
const RESULTS_OF_A_JOB = ['success', 'failure', 'cancelled', 'skipped', ''];
// find's output: no run named, or a queued run's id.
const FOUND = ['', '7690'];
const completeStatus = (script, analyze, upload, reused) => spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
  env: { PATH: process.env.PATH, ANALYZE: analyze, UPLOAD: upload, REUSED: reused }, stdio: 'ignore',
}).status;
// The only results the final job passes on: both succeeded, or the analysis was skipped for a
// queued run find named and its upload succeeded. Any other skip stays red.
const COMPLETE_PASSES = [['success', 'success', ''], ['success', 'success', '7690'], ['skipped', 'success', '7690']];
// The header of the run: value of the step named `name`, as written: a script is a literal | block,
// so a folded > block, which GitHub joins into one line, is refused by its header too.
function runHeaderOf(doc, text, name) {
  let run = null;
  visit(doc, { Map(_, m) { if (m.get('name') === name) run = m.get('run', true) ?? null; } });
  return run ? `run: ${text.slice(run.range[0]).split('\n')[0].trim()}` : null;
}
const GUARD_NAME = 'Refuse a language this scan does not take';
const COMPLETE_NAME = 'Refuse unless every analysis and every upload succeeded';
// The final job's three later steps: the decision script's source named and refused when empty,
// the script fetched from that commit alone, and run with the run's own token.
const SOURCE_NAME = "Name this workflow's own repository and commit";
const SOURCE_ENV = { SOURCE_REPO: '${{ job.workflow_repository }}', SOURCE_SHA: '${{ job.workflow_sha }}' };
const SOURCE = [
  'if [ -z "$SOURCE_REPO" ]; then',
  '  echo "::error title=CodeQL complete::the context job.workflow_repository is empty, so the decision script\'s source is unknown"',
  '  exit 1',
  'fi',
  'if [ -z "$SOURCE_SHA" ]; then',
  '  echo "::error title=CodeQL complete::the context job.workflow_sha is empty, so the decision script\'s commit is unknown"',
  '  exit 1',
  'fi',
  'echo "repo=$SOURCE_REPO" >> "$GITHUB_OUTPUT"',
  'echo "sha=$SOURCE_SHA" >> "$GITHUB_OUTPUT"',
  '',
].join('\n');
// What the source step does with the two contexts: its exit status under bash, and what it wrote
// to its outputs.
function sourceRun(script, repo, sha) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeql-source-'));
  const out = path.join(dir, 'output');
  fs.writeFileSync(out, '');
  try {
    const { status } = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      env: { PATH: process.env.PATH, SOURCE_REPO: repo, SOURCE_SHA: sha, GITHUB_OUTPUT: out }, stdio: 'ignore',
    });
    return { status, output: fs.readFileSync(out, 'utf8') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const FETCH_NAME = 'Fetch the decision script at that commit';
const DECIDE_DIR = '.codeql-decide';
const FETCH_WITH = {
  repository: '${{ steps.source.outputs.repo }}',
  ref: '${{ steps.source.outputs.sha }}',
  token: '${{ github.token }}',
  path: DECIDE_DIR,
  'sparse-checkout': 'codeql',
  'persist-credentials': 'false',
};
const DECIDE_NAME = 'Refuse a serious alert the base does not have';
const DECIDE_RUN = `node ${DECIDE_DIR}/codeql/decide.mjs`;
const COMPLETE_GRANT = { contents: 'read', 'security-events': 'read' };

// The finder: on a push to the default branch alone, read-only on GitHub's machine, its script
// fetched from this workflow's own commit like the decision script, its output the run to reuse.
const FIND_NAME = 'Find the queued analysis of this commit';
const FIND_KEYS = ['name', 'if', 'runs-on', 'timeout-minutes', 'permissions', 'outputs', 'steps'];
const FIND_IF = "${{ github.event_name == 'push' && github.ref == format('refs/heads/{0}', github.event.repository.default_branch) }}";
const FIND_GRANT = { actions: 'read', contents: 'read' };
const FIND_OUTPUTS = { run: '${{ steps.reuse.outputs.run }}' };
const FIND_SOURCE = SOURCE.replaceAll('title=CodeQL complete', 'title=Find the queued analysis').replaceAll("the decision script's", "the reuse script's");
const REUSE_DIR = '.codeql-reuse';
const FIND_FETCH_NAME = 'Fetch the reuse script at that commit';
const FIND_FETCH_WITH = { ...FETCH_WITH, path: REUSE_DIR };
const REUSE_NAME = 'Name the queued run to reuse';
const REUSE_ENV = {
  GITHUB_TOKEN: '${{ github.token }}',
  LANGUAGES: '${{ inputs.languages }}',
  WORKFLOW_REPOSITORY: '${{ steps.source.outputs.repo }}',
  WORKFLOW_SHA: '${{ steps.source.outputs.sha }}',
};
const REUSE_RUN = `node ${REUSE_DIR}/codeql/reuse.mjs`;
// analyze runs unless find named a run; the upload runs when every analysis succeeded, or when
// the analysis was skipped for a run find named; each fetch reads the named run's artifact with
// the run's own token, or this run's with none.
const ANALYZE_IF = '${{ !cancelled() && !needs.find.outputs.run }}';
const FROM_FIND = { 'github-token': "${{ needs.find.outputs.run && github.token || '' }}", 'run-id': '${{ needs.find.outputs.run }}' };
// The header of the run: value at `at` in the document, as written.
function headerAt(doc, text, at) {
  const run = doc.getIn(at, true);
  return run?.range ? `run: ${text.slice(run.range[0]).split('\n')[0].trim()}` : null;
}

// The trusted publishers. The analysis of actions, and of no other
// language, adds dazzer-io to trustedActionsOwnerDataModel, the list github/codeql's
// actions/unpinned-tag query reads (isTrustedOwner, on the segment before the first /), through a
// model pack the analysis's second step writes into CodeQL's package cache, and the analyze step
// names with run-queries' --model-packs through CODEQL_ACTION_EXTRA_OPTIONS.
const TRUST_NAME = "Add dazzer-io to CodeQL's trusted publishers";
const TRUST_KEYS = ['name', 'if', 'run'];
const ACTIONS_ONLY = "${{ matrix.language == 'actions' }}";
const PACK_NAME = 'shared-scan/trusted-publishers';
const PACK_VERSION = '1.0.0';
const PACK_TARGET = 'codeql/actions-all';
const TRUSTED_LIST = 'trustedActionsOwnerDataModel';
const TRUSTED_ROWS = [['dazzer-io']];
// Where CodeQL finds a named pack without a registry: its package cache, under the home folder.
const PACK_DIR = `.codeql/packages/${PACK_NAME}/${PACK_VERSION}`;
const PACK_FILE = `${PACK_DIR}/codeql-pack.yml`;
const MODEL_FILE = `${PACK_DIR}/models/trusted-publishers.model.json`;
const PACK_KEYS = ['name', 'version', 'library', 'extensionTargets', 'dataExtensions'];
const PACK_LINES = [
  `name: ${PACK_NAME}`,
  `version: ${PACK_VERSION}`,
  'library: true',
  `extensionTargets: {${PACK_TARGET}: '*'}`,
  'dataExtensions: [models/*.json]',
];
const MODEL_LINE = `{"extensions": [{"addsTo": {"pack": "${PACK_TARGET}", "extensible": "${TRUSTED_LIST}"}, "data": ${JSON.stringify(TRUSTED_ROWS)}}]}`;
// The step's script as GitHub reads its | block, every line at the block's one indent.
const TRUST = [
  `pack="$HOME/${PACK_DIR}"`,
  'rm -rf "$pack"',
  'mkdir -p "$pack/models"',
  'cat > "$pack/codeql-pack.yml" <<\'PACK\'',
  ...PACK_LINES,
  'PACK',
  'cat > "$pack/models/trusted-publishers.model.json" <<\'MODEL\'',
  MODEL_LINE,
  'MODEL',
  '',
].join('\n');
// The options the analyze step hands CodeQL's database run-queries, by language, by their exact
// text, as CODEQL_ACTION_EXTRA_OPTIONS gives them; the action reads the value with yaml.load
// (github/codeql-action v4.39.3 src/util.ts:83) and puts the options after its own flags
// (src/codeql.ts:779-790). The exact text is the guard. For every language,
// --no-database-extension-packs; for actions, beside it, --model-packs naming the
// trusted-publisher pack.
const NO_DATABASE_PACKS = '--no-database-extension-packs';
const OPTION_FOR = {
  actions: '{"database":{"run-queries":["--model-packs=shared-scan/trusted-publishers@1.0.0","--no-database-extension-packs"]}}',
  'javascript-typescript': '{"database":{"run-queries":["--no-database-extension-packs"]}}',
  python: '{"database":{"run-queries":["--no-database-extension-packs"]}}',
};
const EXTRA = OPTION_FOR.actions;
const EXTRA_OTHER = OPTION_FOR.python;
const EXTRA_OPTIONS = `\${{ matrix.language == 'actions' && '${EXTRA}' || '${EXTRA_OTHER}' }}`;
const ANALYZE_STEP_KEYS = ['name', 'uses', 'env', 'with'];
// What database run-queries takes from an option's value, picked as the action picks it
// (getExtraOptions over database and run-queries, a '*' at either level included,
// src/codeql.ts:1111-1171). The action reads the value with yaml.load (src/util.ts:83) and this
// test reads it with JSON.parse, so this account of what run-queries takes holds only for values
// both read alike, and the exact-text check above is the guard. A value JSON.parse cannot read is
// NOT_JSON, said so in a refusal and never read as what run-queries takes. An empty value is no
// options (src/util.ts:76-81); a value of no shape this test evaluates, or with no list there, is
// null, and its refusal says only that this test could not read it.
const NOT_JSON = Symbol('not JSON');
function runQueriesOf(value) {
  if (typeof value !== 'string') return null;
  if (value === '') return [];
  let o;
  try { o = JSON.parse(value); } catch { return NOT_JSON; }
  const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : null);
  const parts = [list(o?.['*']), list(o?.database?.['*']), list(o?.database?.['run-queries'])];
  return parts.includes(null) ? null : parts.flat();
}
// The value an expression of one of these two shapes gives for a language, as GitHub evaluates
// it (strings compared ignoring case; && and || give back an operand), or null for any other
// shape: ${{ matrix.language == '<l>' }}, and ${{ matrix.language == '<l>' && '<a>' || '<b>' }}.
function forLanguage(expr, language) {
  const s = typeof expr === 'string' ? expr : '';
  const pick = s.match(/^\$\{\{ matrix\.language == '([^']*)' && '([^']*)' \|\| '([^']*)' \}\}$/);
  if (pick) return (language.toLowerCase() === pick[1].toLowerCase() && pick[2]) || pick[3];
  const when = s.match(/^\$\{\{ matrix\.language == '([^']*)' \}\}$/);
  if (when) return language.toLowerCase() === when[1].toLowerCase();
  return null;
}
// The value an env entry gives a language's run, as this test reads it: an unset one is none,
// which the action reads as no options (src/util.ts:76-81); a value holding no ${{ }} is itself;
// an expression as forLanguage reads it.
const envFor = (value, language) => (value === undefined ? '' : typeof value === 'string' && !value.includes('${{') ? value : forLanguage(value, language));
// Every file under `dir`, by its path from there.
function filesUnder(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)))
    .sort();
}
// The step's script run under bash, as GitHub runs a run: step, with a stand-in home holding a
// leftover file where it writes and an empty working folder: its exit status, every file it left
// under the home and in the working folder, and the two files' text.
const LEFTOVER = `${PACK_DIR}/models/leftover.model.json`;
function runTrust(script) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codeql-trust-home-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'codeql-trust-work-'));
  try {
    fs.mkdirSync(path.dirname(path.join(home, LEFTOVER)), { recursive: true });
    fs.writeFileSync(path.join(home, LEFTOVER), '{"extensions": []}\n');
    const status = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd: work, env: { PATH: process.env.PATH, HOME: home }, stdio: 'ignore',
    }).status;
    const read = (f) => (fs.existsSync(path.join(home, f)) ? fs.readFileSync(path.join(home, f), 'utf8') : null);
    return { status, home: filesUnder(home), work: filesUnder(work), pack: read(PACK_FILE), model: read(MODEL_FILE) };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ---- THE READER: the yaml package's parseDocument, every value read as the text written ----
// The file, and every line GitHub reads by its number: the line as written and each key or value
// on it, with that value's source on the line (a block's every line, a # line in it included; a
// comment never).
function read(text) {
  const counter = new LineCounter();
  const doc = parseDocument(text, { schema: 'failsafe', lineCounter: counter });
  if (doc.errors.length) throw new Error(`Could not find a reading of ${WHERE}: ${doc.errors[0].message.split('\n')[0].replace(/:$/, '')}`);
  const file = text.split('\n');
  const live = new Map();
  visit(doc, { Scalar(_, node) {
    const first = counter.linePos(node.range[0]).line;
    text.slice(node.range[0], node.range[1]).split('\n').forEach((src, k) => {
      const n = first + k;
      if (!live.has(n)) live.set(n, { n, line: file[n - 1].trim(), parts: [] });
      live.get(n).parts.push({ node, src });
    });
  } });
  return { doc, top: doc.toJS(), live: [...live.values()].sort((a, b) => a.n - b.n) };
}

// ---- THE RULES ----
const keysOf = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : []);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const exactly = (o, keys) => same([...keysOf(o)].sort(), [...keys].sort());
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
const actionOf = (step) => String(step?.uses ?? '').split('@')[0];
const refOf = (step) => String(step?.uses ?? '').split('@')[1] ?? '';
// A secret, declared or read, the whole context among them: any line holding the word secrets.
const A_SECRET = /\bsecrets\b/i;
const A_SETTING = /\bvars\b/i;
const MATRIX = { 'fail-fast': 'false', matrix: { language: LANGUAGES } };
const STEP_KEYS = ['name', 'uses', 'with'];
const GUARD_KEYS = ['name', 'env', 'run'];
const COMPLETE_KEYS = ['name', 'needs', 'if', 'runs-on', 'timeout-minutes', 'permissions', 'steps'];
const TOP_KEYS = ['name', 'on', 'permissions', 'jobs'];
const ANALYZE_KEYS = ['name', 'needs', 'if', 'runs-on', 'timeout-minutes', 'permissions', 'strategy', 'steps'];
// One upload job for every language, so no strategy: each language's fetch and upload are a pair
// of steps, run only when the caller names the language, its results in a folder of its own.
const UPLOAD_KEYS = ['name', 'needs', 'if', 'runs-on', 'timeout-minutes', 'permissions', 'steps'];
const UPLOAD_NAME = 'Upload CodeQL results';
const UPLOAD_STEP_KEYS = ['name', 'if', 'uses', 'with'];
const NAMED = (l) => `\${{ contains(fromJSON(inputs.languages), '${l}') }}`;
const SENT = (l) => `\${{ runner.temp }}/codeql-sarif-${l}`;
// The matrix each upload-sarif step names, the environment its analysis is stored under. The
// action's input defaults to ${{ toJson(matrix) }}, which in the old per-language upload jobs
// gave {"language":"<l>"}; code scanning keeps one set of analyses per analysis key and
// environment, and a caller's analyses on main are stored under .github/workflows/codeql.yml:upload
// with that environment. In one job with no matrix the default is null, so each
// step names its language's matrix as the old job did, and each analysis carries on in its set.
const MATRIX_FOR = (l) => `{"language":"${l}"}`;
// Whether a step's if: runs it for a caller naming `list`, as GitHub evaluates
// ${{ contains(fromJSON(inputs.languages), '<l>') }} (an element compared ignoring case), or null
// for any other shape.
function namedIn(expr, list) {
  const m = (typeof expr === 'string' ? expr : '').match(/^\$\{\{ contains\(fromJSON\(inputs\.languages\), '([^']*)'\) \}\}$/);
  return m ? list.some((l) => l.toLowerCase() === m[1].toLowerCase()) : null;
}
// The machine a language's analysis gets from a runs-on value, as GitHub evaluates the shapes
// below (strings compared ignoring case; an empty setting is falsy; && and || give back an
// operand), with `vars` the settings as the calling repository sees them and `event` the run's
// github.event_name; null for any other shape.
// The shapes: ${{ vars.<A> || '<label>' }},
// ${{ github.event_name == '<e>' && vars.<A> || vars.<B> || '<label>' }},
// ${{ matrix.language == '<l>' && vars.<A> || vars.<B> || '<label>' }}, and
// ${{ matrix.language == '<l>' && github.event_name == '<e>' && vars.<A> || matrix.language == '<l>' && vars.<B> || github.event_name == '<e>' && vars.<C> || vars.<D> || '<label>' }}.
function machineFor(expr, language, vars, event = 'pull_request') {
  const s = typeof expr === 'string' ? expr : '';
  const is = (a, b) => a.toLowerCase() === b.toLowerCase();
  const one = s.match(/^\$\{\{ vars\.([A-Z0-9_]+) \|\| '([^']*)' \}\}$/);
  if (one) return vars[one[1]] || one[2];
  const queue = s.match(/^\$\{\{ github\.event_name == '([^']*)' && vars\.([A-Z0-9_]+) \|\| vars\.([A-Z0-9_]+) \|\| '([^']*)' \}\}$/);
  if (queue) return (is(event, queue[1]) && vars[queue[2]]) || vars[queue[3]] || queue[4];
  const pick = s.match(/^\$\{\{ matrix\.language == '([^']*)' && vars\.([A-Z0-9_]+) \|\| vars\.([A-Z0-9_]+) \|\| '([^']*)' \}\}$/);
  if (pick) return (is(language, pick[1]) && vars[pick[2]]) || vars[pick[3]] || pick[4];
  const both = s.match(/^\$\{\{ matrix\.language == '([^']*)' && github\.event_name == '([^']*)' && vars\.([A-Z0-9_]+) \|\| matrix\.language == '([^']*)' && vars\.([A-Z0-9_]+) \|\| github\.event_name == '([^']*)' && vars\.([A-Z0-9_]+) \|\| vars\.([A-Z0-9_]+) \|\| '([^']*)' \}\}$/);
  if (both) {
    const [, l1, e1, a, l2, b, e2, c, d, label] = both;
    return (is(language, l1) && is(event, e1) && vars[a]) || (is(language, l2) && vars[b]) || (is(event, e2) && vars[c]) || vars[d] || label;
  }
  return null;
}
// The settings as a calling repository may see them, on a pull request and in the merge queue:
// every one set, the 8-core one empty, a queue one empty, all empty.
const EIGHT = 'example-scan-8-core';
const TWO = 'example-scan-2-core';
const QUEUE_EIGHT = 'example-queue-8-core';
const QUEUE_TWO = 'example-queue-2-core';
const ALL_SET = { SCAN_QUEUE_RUNNER_8: QUEUE_EIGHT, SCAN_RUNNER_8: EIGHT, SCAN_QUEUE_RUNNER_2: QUEUE_TWO, SCAN_RUNNER_2: TWO };
const NONE_SET = { SCAN_QUEUE_RUNNER_8: '', SCAN_RUNNER_8: '', SCAN_QUEUE_RUNNER_2: '', SCAN_RUNNER_2: '' };
const JS = 'javascript-typescript';
const SEEN = [
  { event: 'pull_request', vars: ALL_SET, want: (l) => (l === JS ? EIGHT : TWO), as: 'both settings set' },
  { event: 'pull_request', vars: { ...ALL_SET, SCAN_RUNNER_8: '' }, want: () => TWO, as: 'SCAN_RUNNER_8 empty' },
  { event: 'pull_request', vars: NONE_SET, want: () => 'ubuntu-latest', as: 'both settings empty' },
  { event: 'merge_group', vars: ALL_SET, want: (l) => (l === JS ? QUEUE_EIGHT : QUEUE_TWO), as: 'every setting set in the merge queue' },
  { event: 'merge_group', vars: { ...ALL_SET, SCAN_QUEUE_RUNNER_8: '' }, want: (l) => (l === JS ? EIGHT : QUEUE_TWO), as: 'SCAN_QUEUE_RUNNER_8 empty in the merge queue' },
  { event: 'merge_group', vars: { ...ALL_SET, SCAN_QUEUE_RUNNER_8: '', SCAN_QUEUE_RUNNER_2: '' }, want: (l) => (l === JS ? EIGHT : TWO), as: 'both queue settings empty in the merge queue' },
  { event: 'merge_group', vars: NONE_SET, want: () => 'ubuntu-latest', as: 'every setting empty in the merge queue' },
];
// What the scan must keep scanning, every language the guard takes, each under the security-extended
// suite: one dropped is the scan narrowed, whatever else the reader says of it.
const NARROWED = 'the scan was narrowed';
// Every list of the languages the guard takes a caller may name, each in the guard's order.
const LISTS = ALLOWED.reduce((all, l) => [...all, ...all.map((x) => [...x, l])], [[]]).filter((x) => x.length);
const ALL_SUCCEEDED = "${{ !cancelled() && (needs.analyze.result == 'success' || needs.analyze.result == 'skipped' && needs.find.result == 'success' && needs.find.outputs.run != '') }}";
// What the scan leaves out: test files, which are never shipped, though each of their alerts stood
// open as a finding to answer. The list sits inline in init's config, in this file, so no scanned
// change can edit it; the config holds paths-ignore alone, so production code keeps the same queries.
const TEST_PATHS = ['**/test/**', '**/tests/**', '**/__tests__/**', '**/*.test.*', '**/*.spec.*', '**/test_*.py'];
// init's config input as GitHub hands it to the action, a literal | block's text.
const CONFIG = ['paths-ignore:', ...TEST_PATHS.map((p) => `  - '${p}'`), ''].join('\n');
const SKIPS_TESTS = 'the shared scan does not leave test files out';
// The config as the action reads it (a YAML document), or null when it is no text yaml can read.
function configOf(text) {
  if (typeof text !== 'string') return null;
  const d = parseDocument(text);
  return d.errors.length ? null : d.toJS();
}

function judgeShared(text) {
  const refusals = [];
  const no = (what, why) => refusals.push(`Could not find ${what} in the shared scan ${WHERE}: ${why}.`);
  let doc, top, live;
  try { ({ doc, top, live } = read(text)); } catch (e) { return [e.message]; }

  // No secret, declared or read; four settings, SETTINGS, as the analysis job's machine alone. A block's body is read whole, its # lines included.
  for (const { n, line, parts } of live) {
    if (parts.some((p) => A_SECRET.test(p.src))) no('a scan free of secrets', `line ${n} reads ${line}, and the shared scan declares no secret and reads none, so a caller never hands one to it`);
  }
  const machine = doc.getIn(['jobs', 'analyze', 'runs-on'], true);
  for (const { n, line, parts } of live) {
    if (parts.some((p) => A_SETTING.test(p.src) && !(p.node === machine && machine.value === SCAN))) no(`${SETTINGS_SAID} as the only settings it reads`, `line ${n} reads ${line}, and the shared scan reads no setting but ${SETTINGS_SAID}, written ${SCAN} as the analysis job's machine`);
  }
  // No backslash inside a double-quoted value, where YAML decodes it as an escape (so a secret or a
  // setting could be spelled past the two rules above); a block's body is literal, and not read so.
  for (const { n, line, parts } of live) {
    if (parts.some((p) => p.node.type === 'QUOTE_DOUBLE' && p.src.includes('\\'))) no('a double-quoted value without a backslash', `line ${n} reads ${line}, and YAML decodes a backslash in a double-quoted value as an escape, so the words this test reads are not the words GitHub reads`);
  }

  // The top, whole.
  if (!exactly(top, TOP_KEYS)) no(`the workflow's top holding exactly ${TOP_KEYS.join(', ')}`, `it holds ${show(keysOf(top))}, and a key at the top (an env:, defaults: or concurrency:) reaches every job`);
  const on = top.on;
  if (!same(keysOf(on), ['workflow_call'])) {
    no('workflow_call as the only trigger', `it is started by ${show(on)}, and the shared scan runs only when a repository calls it, so its own repository's changes never start it and a change can never run its own copy`);
  }
  const call = on?.workflow_call;
  if (!same(keysOf(call), ['inputs'])) no('workflow_call holding inputs alone', `workflow_call holds ${show(call)}, and the scan takes no secret and gives no output`);
  if (!same(keysOf(call?.inputs), ['languages'])) no('languages as its one input', `its inputs are ${show(call?.inputs)}`);
  const input = call?.inputs?.languages;
  if (!exactly(input, ['description', 'required', 'type']) || input?.type !== 'string' || input?.required !== 'true') {
    no('languages as a required string input, holding description, required and type alone', `languages reads ${show(input)}, and a caller must name its languages, a JSON list in a string`);
  }
  if (!same(top.permissions, {})) no('no token at the workflow\'s top (permissions: {}), each job naming its own grant', `the workflow grants ${show(top.permissions)}`);
  if (!exactly(top.jobs, ['find', 'analyze', 'upload', 'complete'])) {
    no('the four jobs find, analyze, upload and complete', `its jobs are ${show(keysOf(top.jobs))}`);
    return refusals;
  }
  // No job but upload holds a write.
  for (const [id, job] of Object.entries(top.jobs)) {
    const p = job?.permissions;
    if (id !== 'upload' && (typeof p !== 'object' || p === null || Object.values(p).some((v) => v !== 'read'))) no('the upload job as the only job holding a write', `job ${id} grants ${show(p)}`);
  }
  const stepsOf = (steps, name, want, keysFor = () => STEP_KEYS) => {
    if (!same(steps.map(actionOf), want)) no(`the ${name}'s steps, exactly ${want.join(', ')}`, `its steps use ${show(steps.map(actionOf))}`);
    for (const st of steps) {
      const keys = keysFor(st);
      if (!exactly(st, keys)) no(`step ${actionOf(st)} of the ${name} holding exactly ${keys.join(', ')}`, `it holds ${show(keysOf(st))}, and a step's if:, env:, run: or continue-on-error: changes what the scan does`);
    }
    return steps;
  };

  // The finder: a push to the default branch alone, read-only, on GitHub's machine, its script
  // fetched from this workflow's own commit.
  const f = top.jobs.find;
  if (!exactly(f, FIND_KEYS)) no(`the find job holding exactly ${FIND_KEYS.join(', ')}`, `it holds ${show(keysOf(f))}`);
  if (f.name !== FIND_NAME) no(`${FIND_NAME} as the find job's name`, `it is named ${show(f.name)}`);
  if (f.if !== FIND_IF) no(`the find job running on a push to the default branch alone (if: ${FIND_IF})`, `its if: reads ${show(f.if)}, and pull request and merge-queue runs never reuse`);
  if (f['runs-on'] !== 'ubuntu-latest') no('ubuntu-latest, written as a literal label, as the find job\'s machine', `it reads ${show(f['runs-on'])}`);
  if (!same(f.permissions, FIND_GRANT)) no('actions: read and contents: read as the find job\'s token, and nothing else', `it grants ${show(f.permissions)}`);
  if (!same(f.outputs, FIND_OUTPUTS)) no(`the find job's one output, run: ${FIND_OUTPUTS.run}`, `its outputs read ${show(f.outputs)}`);
  const fsteps = Array.isArray(f.steps) ? f.steps : [];
  const [fsource, ffetch, freuse] = fsteps;
  if (fsteps.length !== 3) no('the find job\'s three steps: the source named, the script fetched and run', `it has ${fsteps.length} steps`);
  if (!exactly(fsource, ['name', 'id', 'env', 'run']) || fsource?.name !== SOURCE_NAME || fsource?.id !== 'source' || !same(fsource?.env, SOURCE_ENV) || fsource?.run !== FIND_SOURCE) {
    no(`the find job's first step, ${SOURCE_NAME}, id source, reading job.workflow_repository and job.workflow_sha through env alone, its script exactly as this test holds it`, `it reads ${show(fsource)}`);
  }
  const fsourceHeader = headerAt(doc, text, ['jobs', 'find', 'steps', 0, 'run']);
  if (fsourceHeader !== 'run: |') no('the find job\'s source script written as a literal block (run: |)', `its run: line reads ${show(fsourceHeader)}`);
  if (typeof fsource?.run === 'string') {
    const cases = [['', 'abc'], ['example-org/.github', ''], ['', '']].filter(([r, s]) => sourceRun(fsource.run, r, s).status === 0);
    if (cases.length) no('the find job\'s source step refusing an empty job.workflow_repository or job.workflow_sha', `run under bash, it passes on ${show(cases)}, and an empty one leaves the checkout to its defaults, the change itself`);
  }
  if (!exactly(ffetch, STEP_KEYS) || ffetch?.name !== FIND_FETCH_NAME || actionOf(ffetch) !== 'actions/checkout' || !same(ffetch?.with, FIND_FETCH_WITH)) {
    no(`the reuse script fetched from this workflow's own commit, the codeql folder alone, with the run's own token and keeping no credential (${show(FIND_FETCH_WITH)})`, `the find job's second step reads ${show(ffetch)}`);
  }
  if (!exactly(freuse, ['name', 'id', 'env', 'run']) || freuse?.name !== REUSE_NAME || freuse?.id !== 'reuse' || !same(freuse?.env, REUSE_ENV) || freuse?.run !== REUSE_RUN) {
    no(`the find job's third step, ${REUSE_NAME}, id reuse, running ${REUSE_RUN} with exactly ${show(REUSE_ENV)}`, `it reads ${show(freuse)}`);
  }

  // The analysis: one language per entry, read-only, on the scan machines, four steps.
  const a = top.jobs.analyze;
  if (!exactly(a, ANALYZE_KEYS)) no(`the analysis job holding exactly ${ANALYZE_KEYS.join(', ')}`, `it holds ${show(keysOf(a))}, and a key it does not name (an environment:, an env:) changes when or how it scans`);
  if (a.needs !== 'find' || a.if !== ANALYZE_IF) no(`the analysis waiting on find and running unless find named a run to reuse (if: ${ANALYZE_IF})`, `its needs: reads ${show(a.needs)} and its if: ${show(a.if)}`);
  if (a['runs-on'] !== SCAN) no(`${SCAN} as the analysis job's machine`, `it reads ${show(a['runs-on'])}, and the scan machines hold the analysis, GitHub's while the settings are empty`);
  // Which machine each language's analysis gets, for every way a caller may see the settings: the
  // javascript analysis on the 8-core set, every other language on the 2-core set, an empty
  // setting falling through.
  for (const { event, vars, want, as } of SEEN) {
    for (const l of ALLOWED) {
      const got = machineFor(a['runs-on'], l, vars, event);
      if (got === want(l)) continue;
      if (got === null) { no(`a machine choice this test can read for ${l}`, `runs-on reads ${show(a['runs-on'])}`); break; }
      if (l === 'javascript-typescript' && got === TWO) {
        no(`the javascript-typescript analysis on the 8-core scan set, SCAN_RUNNER_8, with ${as}`, `the javascript analysis runs on the two-core scan machine: runs-on reads ${show(a['runs-on'])}, and that analysis sets the queue's pace there, short of processor`);
      } else {
        no(`the ${l} analysis on ${want(l)} with ${as}`, `runs-on reads ${show(a['runs-on'])}, which gives it ${show(got)}: javascript-typescript alone moves to the 8-core set, every other language stays on the 2-core set, and an empty setting falls through`);
      }
    }
  }
  if (!same(a.permissions, { contents: 'read', actions: 'read' })) no('a read-only token on the analysis job, contents: read and actions: read alone', `it grants ${show(a.permissions)}, and a write token on a machine of ours sits within reach of whatever ran there before it, so the analysis uploads nothing`);
  if (!same(a.strategy, MATRIX)) no(`one analysis per language, the strategy exactly fail-fast: false and the matrix ${LANGUAGES}`, `its strategy reads ${show(a.strategy)}`);
  // Its first step refuses any language but the three, its second trusts dazzer-io for actions
  // alone, then the four scan steps.
  const [guard, trust, ...rest] = Array.isArray(a.steps) ? a.steps : [];
  if (!exactly(guard, GUARD_KEYS) || !same(guard?.env, { LANGUAGE }) || guard?.run !== GUARD) {
    no('the language guard as the analysis\'s first step, exactly as this test holds it (name, env LANGUAGE and its case script)', `the first step reads ${show(guard)}`);
  }
  const guardHeader = runHeaderOf(doc, text, GUARD_NAME);
  if (guardHeader !== 'run: |') no('the language guard\'s script written as a literal block (run: |)', `its run: line reads ${show(guardHeader)}, and a folded > block is joined into one line, which turns exit 1 into words echo prints`);
  const takes = [...ALLOWED, ...OTHERS].filter((l) => typeof guard?.run === 'string' && guardStatus(guard.run, l) === 0);
  if (!same(takes, ALLOWED)) no(`a guard taking exactly ${ALLOWED.join(', ')}`, `run under bash, the analysis's first step takes ${show(takes)}, and any other language joins by its own decision, since build mode none for it may read the change's build files`);
  const dropped = ALLOWED.filter((l) => !takes.includes(l));
  if (dropped.length) no(`every language it scanned, ${ALLOWED.join(', ')}, still taken`, `${NARROWED}: run under bash, the analysis's first step refuses ${show(dropped)}`);
  // The trusted publishers: the second step, before the checkout, so it
  // reads nothing the change wrote; for actions alone; handed no token; its script run here.
  if (!exactly(trust, TRUST_KEYS) || trust?.name !== TRUST_NAME) {
    no(`the trusted-publisher step as the analysis's second step, before the checkout, named ${TRUST_NAME} and holding exactly ${TRUST_KEYS.join(', ')}`, `the second step reads ${show(trust)}, and the step is handed no token, no secret and no input, and reads nothing the change wrote`);
  }
  if (trust?.if !== ACTIONS_ONLY) no(`the trusted-publisher step running for actions alone (if: ${ACTIONS_ONLY})`, `its if: reads ${show(trust?.if)}`);
  const trustRuns = ALLOWED.filter((l) => forLanguage(trust?.if, l) === true);
  if (!same(trustRuns, ['actions'])) no('the trusted-publisher step running for actions and no other language', `its if: runs it for ${show(trustRuns)}, and the pack extends ${PACK_TARGET} alone`);
  if (typeof trust?.run !== 'string' || /\$\{\{|token/i.test(trust.run)) no('the trusted-publisher step\'s script free of ${{ }} and of any token', `it reads ${show(trust?.run)}, and the step holds no token and reads nothing the change wrote`);
  if (trust?.run !== TRUST) no('the trusted-publisher step\'s script exactly as this test holds it', `it reads ${show(trust?.run)}`);
  const trustHeader = runHeaderOf(doc, text, TRUST_NAME);
  if (trustHeader !== 'run: |') no('the trusted-publisher step\'s script written as a literal block (run: |)', `its run: line reads ${show(trustHeader)}`);
  const indents = [...new Set(String(trust?.run ?? '').split('\n').filter(Boolean).map((l) => l.match(/^ */)[0].length))];
  if (indents.length !== 1) no('the trusted-publisher step\'s script with every line at one indent', `its lines sit at ${show(indents)} spaces, and GitHub keeps a line's extra indent, so the files it writes would not be the files this test reads`);
  if (typeof trust?.run === 'string') {
    const ran = runTrust(trust.run);
    if (ran.status !== 0) no('the trusted-publisher step\'s script passing under bash', `it exits ${ran.status}`);
    if (!same(ran.home, [PACK_FILE, MODEL_FILE].sort()) || ran.work.length) {
      no(`exactly the two files of the pack written, ${PACK_FILE} and ${MODEL_FILE} under the home folder, and nothing else`, `run under bash over a leftover file in its folder, it leaves ${show(ran.home)} under the home and ${show(ran.work)} in the working folder, and a file left in the pack's models folder would be read as part of it`);
    }
    const pack = Object.fromEntries((ran.pack ?? '').split('\n').filter(Boolean).map((l) => { const m = l.match(/^([A-Za-z]+): (.*)$/); return m ? [m[1], m[2]] : [l, null]; }));
    if (!exactly(pack, PACK_KEYS) || pack.version !== PACK_VERSION || pack.library !== 'true' || pack.dataExtensions !== '[models/*.json]') {
      no(`the pack ${PACK_FILE} holding exactly ${PACK_KEYS.join(', ')}, version ${PACK_VERSION}, library: true and its one models folder`, `it reads ${show(ran.pack)}`);
    }
    if (pack.name !== PACK_NAME) no(`the pack's name, ${PACK_NAME}`, `its name: reads ${show(pack.name)}`);
    if (pack.extensionTargets !== `{${PACK_TARGET}: '*'}`) no(`the pack's extension target, ${PACK_TARGET} alone`, `its extensionTargets: reads ${show(pack.extensionTargets)}, and the list actions/unpinned-tag reads lives in ${PACK_TARGET}`);
    let model = null;
    try { model = JSON.parse(ran.model ?? ''); } catch { /* refused below */ }
    const ext = Array.isArray(model?.extensions) && model.extensions.length === 1 ? model.extensions[0] : null;
    if (!exactly(model, ['extensions']) || !exactly(ext, ['addsTo', 'data']) || !same(ext?.addsTo, { pack: PACK_TARGET, extensible: TRUSTED_LIST })) {
      no(`one data extension in ${MODEL_FILE}, adding to ${TRUSTED_LIST} of ${PACK_TARGET}`, `it reads ${show(ran.model)}`);
    }
    if (!same(ext?.data, TRUSTED_ROWS)) no(`the one data row ${JSON.stringify(TRUSTED_ROWS[0])} in ${TRUSTED_LIST}`, `its data reads ${show(ext?.data)}, and the list names dazzer-io alone: any other owner's call without a commit still raises the alert`);
  }
  // No --additional-packs anywhere: the action passes its own for a pull request's diff-informed
  // analysis (src/analyze.ts:468-469), and the scan leaves that option to it.
  for (const { n, line, parts } of live) {
    if (parts.some((p) => /additional-packs/.test(p.src))) no('a scan free of --additional-packs', `line ${n} reads ${line}, and the action passes its own --additional-packs for a pull request's diff-informed analysis`);
  }

  const want = ['actions/checkout', `${CODEQL}init`, `${CODEQL}analyze`, 'actions/upload-artifact'];
  const steps = stepsOf(rest, 'analysis', want, (st) => (actionOf(st) === `${CODEQL}analyze` ? ANALYZE_STEP_KEYS : STEP_KEYS));
  const [checkout, init, analyze, keep] = steps;
  // The options database run-queries takes, on the analyze step alone, by their exact text for
  // each language (OPTION_FOR): --no-database-extension-packs for every language,
  // and for actions --model-packs beside it.
  if (!same(analyze?.env, { CODEQL_ACTION_EXTRA_OPTIONS: EXTRA_OPTIONS })) {
    no(`the analyze step's env exactly CODEQL_ACTION_EXTRA_OPTIONS: ${EXTRA_OPTIONS}`, `its env reads ${show(analyze?.env)}`);
  }
  const options = ALLOWED.map((l) => [l, envFor(analyze?.env?.CODEQL_ACTION_EXTRA_OPTIONS, l)]);
  for (const [l, got] of options) {
    if (got !== OPTION_FOR[l]) {
      const takes = runQueriesOf(got);
      if (takes === null) {
        no(`the option ${OPTION_FOR[l]} for ${l}`, `CODEQL_ACTION_EXTRA_OPTIONS holds, for ${l}, a value this test could not read`);
        continue;
      }
      const gives = `CODEQL_ACTION_EXTRA_OPTIONS gives ${got === '' ? 'an empty value' : show(got)} for ${l}`;
      if (takes === NOT_JSON) {
        no(`the option ${OPTION_FOR[l]} for ${l}`, `${gives}, which is not JSON this test can read, so what database run-queries takes is not read here`);
        continue;
      }
      const omits = takes.includes(NO_DATABASE_PACKS) ? '' : `, which leaves out ${NO_DATABASE_PACKS}`;
      no(`the option ${OPTION_FOR[l]} for ${l}`, `${gives}, so database run-queries takes ${show(takes)}${omits}`);
    }
  }
  const named = String(options[0]?.[1] ?? '').match(/--model-packs=([^"@]+)@([^"]+)"/);
  if (!named || `.codeql/packages/${named[1]}/${named[2]}` !== PACK_DIR) no(`the option naming the pack the trusted-publisher step writes, ${PACK_NAME}@${PACK_VERSION}`, `for actions it names ${show(named ? `${named[1]}@${named[2]}` : options[0]?.[1])}`);
  if (!same(checkout?.with, { 'fetch-depth': '1', 'persist-credentials': 'false' })) no('a checkout of one commit keeping no credential (fetch-depth: 1, persist-credentials: false, and nothing else)', `the checkout takes ${show(checkout?.with)}`);
  if (!same(init?.with, { languages: LANGUAGE, 'build-mode': 'none', queries: 'security-extended', config: CONFIG })) no('init with the language, build-mode none, the inline config leaving test files out and the security-extended suite, and nothing else', `init takes ${show(init?.with)}`);
  if (init?.with?.queries !== 'security-extended') no('the security-extended suite on every analysis', `${NARROWED}: init's queries read ${show(init?.with?.queries)}`);
  const config = configOf(init?.with?.config);
  const ignored = Array.isArray(config?.['paths-ignore']) ? config['paths-ignore'] : [];
  const scanned = TEST_PATHS.filter((p) => !ignored.includes(p));
  if (scanned.length) no(`init's config leaving out every test file, ${TEST_PATHS.join(', ')}`, `${SKIPS_TESTS}: init's config reads ${show(init?.with?.config)}, so ${show(scanned)} are still scanned, and each alert in a file that is never shipped stands open as a finding to answer`);
  if (!same(config, { 'paths-ignore': TEST_PATHS }) || init?.with?.config !== CONFIG) {
    no(`init's config holding paths-ignore alone, exactly ${show(TEST_PATHS)}, written as this test holds it`, `it reads ${show(init?.with?.config)}, and a query, a pack or another path there would change how production code is scanned`);
  }
  const aw = analyze?.with ?? {};
  if (!same(aw, { category: CATEGORY, upload: 'never', 'upload-database': 'false', output: RESULTS, 'post-processed-sarif-path': SARIF })) {
    no(`the analyze step with the category ${CATEGORY}, upload: never, upload-database: false and its two outputs, ${RESULTS} and ${SARIF}, and nothing else`, `analyze takes ${show(analyze?.with)}`);
  }
  const kw = keep?.with ?? {};
  if (kw.name !== ARTIFACT || kw.path !== SARIF || kw['if-no-files-found'] !== 'error' || !/^[1-9][0-9]*$/.test(kw['retention-days'] ?? '') || !exactly(kw, ['name', 'path', 'if-no-files-found', 'retention-days'])) {
    no(`the results kept as the artifact ${ARTIFACT}, from analyze's post-processed results, refusing an empty one, kept some days, and nothing else`, `upload-artifact takes ${show(keep?.with)}`);
  }

  // The upload: one job on GitHub's machine, the only write, every language or none, each language
  // in turn under its own category.
  const u = top.jobs.upload;
  if (!exactly(u, UPLOAD_KEYS)) no(`the upload job holding exactly ${UPLOAD_KEYS.join(', ')}`, `it holds ${show(keysOf(u))}, and one upload job sends every language in turn, so it holds no strategy`);
  if (u.name !== UPLOAD_NAME) no(`${UPLOAD_NAME} as the upload job's name, one fixed name, whatever languages a caller names`, `it is named ${show(u.name)}`);
  if (u['runs-on'] !== 'ubuntu-latest') no('ubuntu-latest, written as a literal label, as the upload job\'s machine', `it reads ${show(u['runs-on'])}, and the one job holding security-events: write stays on GitHub's computers`);
  if (!same(u.permissions, { contents: 'read', actions: 'read', 'security-events': 'write' })) no('contents: read, actions: read and security-events: write as the upload job\'s token, and nothing else', `it grants ${show(u.permissions)}`);
  if (!same(u.needs, ['find', 'analyze'])) no('the upload waiting on find and the analysis', `its needs: reads ${show(u.needs)}`);
  if (u.if !== ALL_SUCCEEDED) no(`the upload running only when every language's analysis succeeded, or was skipped for a run find named (if: ${ALL_SUCCEEDED})`, `its if: reads ${show(u.if)}, and a partial scan never passes: a failed analysis uploads nothing and the run is red, a cancelled one uploads nothing and the run ends cancelled`);
  const usteps = stepsOf(Array.isArray(u.steps) ? u.steps : [], 'upload', ALLOWED.flatMap(() => ['actions/download-artifact', `${CODEQL}upload-sarif`]), () => UPLOAD_STEP_KEYS);
  ALLOWED.forEach((l, k) => {
    const [fetch, send] = [usteps[2 * k], usteps[2 * k + 1]];
    if (fetch?.if !== NAMED(l) || send?.if !== NAMED(l)) no(`the fetch and the upload of ${l}'s results running when the caller names ${l} (if: ${NAMED(l)})`, `their if: lines read ${show(fetch?.if)} and ${show(send?.if)}`);
    if (!same(fetch?.with, { name: `codeql-sarif-${l}`, path: SENT(l), ...FROM_FIND })) no(`the artifact codeql-sarif-${l} of this run, or of the run find named, fetched by name, path, ${show(FROM_FIND)} alone, into ${SENT(l)}, a folder of its own, so a missing one fails the upload`, `download-artifact takes ${show(fetch?.with)}`);
    if (!same(send?.with, { sarif_file: SENT(l), category: `/language:${l}`, matrix: MATRIX_FOR(l) })) no(`upload-sarif sending ${l}'s fetched results from ${SENT(l)} under the category /language:${l} and the matrix ${MATRIX_FOR(l)}, and nothing else`, `upload-sarif takes ${show(send?.with)}`);
    let env = null;
    try { env = JSON.parse(send?.with?.matrix ?? ''); } catch { /* refused below */ }
    const sentAs = String(send?.with?.category ?? '').replace(/^\/language:/, '');
    const fetchedAs = String(fetch?.with?.name ?? '').replace(/^codeql-sarif-/, '');
    if (!exactly(env, ['language']) || env.language !== l || sentAs !== l || fetchedAs !== l) {
      no(`the upload of ${l}'s results under the matrix {"language":"${l}"}, agreeing with its category /language:${l} and its artifact codeql-sarif-${l}, the environment its analyses are stored under on main`, `its matrix reads ${show(send?.with?.matrix)}, its category ${show(send?.with?.category)} and its artifact ${show(fetch?.with?.name)}, and code scanning keeps one set of analyses per analysis key and environment, so another environment starts a new set and leaves the old one standing`);
    }
  });
  const unsent = ALLOWED.filter((l) => !usteps.some((st) => actionOf(st) === `${CODEQL}upload-sarif` && st?.with?.category === `/language:${l}`));
  if (unsent.length) no(`the results of every language it scanned, ${ALLOWED.join(', ')}, sent to code scanning`, `${NARROWED}: no upload sends ${show(unsent)}`);
  // What the upload sends for every list a caller may name: each named language once, in turn,
  // under its own category, from a folder no other language's results are fetched into.
  for (const list of LISTS) {
    const runs = usteps.filter((st) => namedIn(st?.if, list) === true);
    const sends = runs.filter((st) => actionOf(st) === `${CODEQL}upload-sarif`).map((st) => st?.with?.category);
    const into = runs.filter((st) => actionOf(st) === 'actions/download-artifact').map((st) => st?.with?.path);
    const want = list.map((l) => `/language:${l}`);
    if (!same(sends, want) || new Set(into).size !== into.length) no(`the upload sending, for a caller naming ${show(list)}, exactly ${show(want)} in turn, each language's results fetched into a folder of its own`, `it sends ${show(sends)}, fetching into ${show(into)}`);
  }

  // The final job: the one check a caller requires, on GitHub's machine, with no token, failing
  // unless the analysis and the upload both succeeded.
  const c = top.jobs.complete;
  if (!exactly(c, COMPLETE_KEYS)) no(`the final job complete holding exactly ${COMPLETE_KEYS.join(', ')}`, `it holds ${show(keysOf(c))}`);
  if (c.name !== 'CodeQL complete') no('CodeQL complete as the final job\'s name, the same whatever languages a caller names', `it is named ${show(c.name)}, and a caller requires that one check by name`);
  if (!same(c.needs, ['find', 'analyze', 'upload'])) no('the final job needing find, the analysis and the upload', `its needs: reads ${show(c.needs)}`);
  if (c.if !== '${{ always() }}') no('the final job running always (if: ${{ always() }})', `its if: reads ${show(c.if)}, and a check that is skipped reads as success to a required-check rule`);
  if (c['runs-on'] !== 'ubuntu-latest') no('ubuntu-latest, written as a literal label, as the final job\'s machine', `it reads ${show(c['runs-on'])}`);
  if (!same(c.permissions, COMPLETE_GRANT)) no('contents: read and security-events: read as the final job\'s token, and nothing else', `it grants ${show(c.permissions)}, and it reads the alerts and fetches its script, writing nothing`);
  const csteps = Array.isArray(c.steps) ? c.steps : [];
  const [done, source, fetch, decide, ...more] = csteps;
  if (!exactly(done, GUARD_KEYS) || done?.name !== COMPLETE_NAME || !same(done?.env, { ANALYZE: '${{ needs.analyze.result }}', UPLOAD: '${{ needs.upload.result }}', REUSED: '${{ needs.find.outputs.run }}' })) {
    no(`the final job's first step, named ${COMPLETE_NAME}, passing the two results and find's run through env alone`, `its steps read ${show(c.steps)}`);
  }
  if (more.length || csteps.length !== 4) no('the final job\'s four steps: the results refused, the source named, the script fetched and run', `it has ${csteps.length} steps`);
  if (!exactly(source, ['name', 'id', 'env', 'run']) || source?.name !== SOURCE_NAME || source?.id !== 'source' || !same(source?.env, SOURCE_ENV)) {
    no(`the final job's second step, ${SOURCE_NAME}, id source, reading job.workflow_repository and job.workflow_sha through env alone`, `it reads ${show(source)}`);
  }
  if (source?.run !== SOURCE) no('the source step\'s script exactly as this test holds it', `it reads ${show(source?.run)}`);
  const sourceHeader = runHeaderOf(doc, text, SOURCE_NAME);
  if (sourceHeader !== 'run: |') no('the source step\'s script written as a literal block (run: |)', `its run: line reads ${show(sourceHeader)}`);
  if (typeof source?.run === 'string') {
    const cases = [['', 'abc'], ['example-org/.github', ''], ['', '']].filter(([r, s]) => sourceRun(source.run, r, s).status === 0);
    if (cases.length) no('the source step refusing an empty job.workflow_repository or job.workflow_sha', `run under bash, it passes on ${show(cases)}, and an empty one leaves the checkout to its defaults, the change itself`);
    const good = sourceRun(source.run, 'example-org/.github', 'abc');
    if (good.status !== 0 || good.output !== 'repo=example-org/.github\nsha=abc\n') no('the source step naming the repository and commit as its outputs repo and sha', `run under bash, it exits ${good.status} and writes ${show(good.output)}`);
  }
  if (!exactly(fetch, STEP_KEYS) || fetch?.name !== FETCH_NAME || actionOf(fetch) !== 'actions/checkout') {
    no(`the final job's third step, ${FETCH_NAME}, an actions/checkout holding exactly ${STEP_KEYS.join(', ')}`, `it reads ${show(fetch)}`);
  }
  if (!same(fetch?.with, FETCH_WITH)) no(`the decision script fetched from this workflow's own commit, the codeql folder alone, with the run's own token and keeping no credential (${show(FETCH_WITH)})`, `the checkout takes ${show(fetch?.with)}`);
  if (!exactly(decide, GUARD_KEYS) || decide?.name !== DECIDE_NAME || !same(decide?.env, { GITHUB_TOKEN: '${{ github.token }}' }) || decide?.run !== DECIDE_RUN) {
    no(`the final job's fourth step, ${DECIDE_NAME}, running ${DECIDE_RUN} with the run's own token alone (GITHUB_TOKEN: \${{ github.token }})`, `it reads ${show(decide)}`);
  }
  if (typeof done?.run !== 'string' || done.run.includes('${{')) no('the final job\'s script free of ${{ }}', `it reads ${show(done?.run)}, and the results reach it through env, never written into the script`);
  if (done?.run !== COMPLETE) no('the final job\'s script exactly as this test holds it', `it reads ${show(done?.run)}`);
  const doneHeader = runHeaderOf(doc, text, COMPLETE_NAME);
  if (doneHeader !== 'run: |') no('the final job\'s script written as a literal block (run: |)', `its run: line reads ${show(doneHeader)}`);
  const passes = RESULTS_OF_A_JOB.flatMap((x) => RESULTS_OF_A_JOB.flatMap((y) => FOUND.map((z) => [x, y, z]))).filter(([x, y, z]) => typeof done?.run === 'string' && completeStatus(done.run, x, y, z) === 0);
  if (!same(passes, COMPLETE_PASSES)) no('a final job passing only when the analysis and the upload both succeeded, or the analysis was skipped for a run find named and the upload succeeded', `run under bash, it passes on ${show(passes)}`);

  // Every action by commit, wherever its step sits; CodeQL's three by one pin.
  const used = [...fsteps, ...(Array.isArray(a.steps) ? a.steps : []), ...usteps, ...csteps].filter((st) => st?.uses !== undefined);
  for (const st of used) {
    if (!/^[0-9a-f]{40}$/.test(refOf(st))) no(`a commit as the ref of ${actionOf(st)}`, `it is used at ${show(st?.uses)}`);
  }
  const codeqlRefs = used.filter((st) => actionOf(st).startsWith(CODEQL)).map(refOf);
  if (new Set(codeqlRefs).size !== 1) no("one commit for CodeQL's actions", `they are used at ${show([...new Set(codeqlRefs)])}`);
  return refusals;
}

function readFile() {
  assert.ok(fs.existsSync(FILE), `Could not find the shared scan ${WHERE}: every repository calls it in place of a CodeQL copy of its own`);
  return fs.readFileSync(FILE, 'utf8');
}

test('the shared CodeQL scan scans what it says and holds no more than it needs', () => {
  const refusals = judgeShared(readFile());
  assert.ok(refusals.length === 0, refusals.join('\n'));
});

// ---- THE QUEUE ROUTE: every scan a merge_group run reaches reads the queue's machine first ----
const SECURITY_SCAN = '.github/workflows/security-scan.yml';
const ROUTED = [WHERE, SECURITY_SCAN];
// Every job's runs-on a merge-queue run reaches (the workflow starts on merge_group, or is called
// by a workflow that may) reading a SCAN_RUNNER_<N> must read SCAN_QUEUE_RUNNER_<N> on merge_group
// before it; the shared security scan's jobs read exactly SCAN_QUEUE_2, an empty queue setting
// falling through to today's machine.
function judgeQueueRoute(where, text) {
  const refusals = [];
  const no = (what, why) => refusals.push(`Could not find ${what} in ${where}: ${why}.`);
  const doc = parseDocument(text, { schema: 'failsafe' });
  if (doc.errors.length) return [`Could not find a reading of ${where}: ${doc.errors[0].message.split('\n')[0]}`];
  const top = doc.toJS() ?? {};
  const on = top.on;
  const triggers = typeof on === 'string' ? [on] : Array.isArray(on) ? on : keysOf(on);
  if (!triggers.some((t) => t === 'merge_group' || t === 'workflow_call')) return refusals;
  for (const [id, job] of Object.entries(top.jobs ?? {})) {
    const machine = typeof job?.['runs-on'] === 'string' ? job['runs-on'] : JSON.stringify(job?.['runs-on'] ?? '');
    for (const [read, n] of machine.matchAll(/vars\.SCAN_RUNNER_(\d+)\b/g)) {
      const queue = machine.indexOf(`github.event_name == 'merge_group' && vars.SCAN_QUEUE_RUNNER_${n}`);
      if (queue < 0 || queue > machine.indexOf(read)) {
        no(`SCAN_QUEUE_RUNNER_${n} read first on merge_group by job ${id}'s machine`, `its runs-on reads ${machine}, which a merge-queue run reaches, and a machine taken back mid-run fails a required check, which throws the change out of the queue`);
      }
    }
    if (where !== SECURITY_SCAN || !/\bvars\b/.test(machine)) continue;
    if (machine !== SCAN_QUEUE_2) no(`${SCAN_QUEUE_2} as job ${id}'s machine`, `its runs-on reads ${machine}`);
    for (const { event, vars, want, as } of SEEN) {
      const got = machineFor(machine, 'python', vars, event);
      if (got !== want('python')) no(`job ${id} on ${want('python')} with ${as}`, `its runs-on reads ${machine}, which gives it ${show(got)}`);
    }
  }
  return refusals;
}
const readRouted = (where) => fs.readFileSync(fileURLToPath(new URL(`../${where}`, import.meta.url)), 'utf8');

test('every scan a merge-queue run reaches reads SCAN_QUEUE_RUNNER_<N> first, an empty one falling through to today\'s machine', () => {
  const refusals = ROUTED.flatMap((where) => judgeQueueRoute(where, readRouted(where)));
  assert.ok(refusals.length === 0, refusals.join('\n'));
});
// Kept cases: each plant into a real file must be refused.
function plantRoute(name, where, change, says) {
  test(`kept case, refused: ${name}`, () => {
    const real = readRouted(where);
    const text = change(real);
    assert.ok(text !== real, `Could not find the place to plant ${name} in ${where}: the plant changed nothing, so this case would prove nothing`);
    const refusals = judgeQueueRoute(where, text);
    assert.ok(refusals.some((r) => says.test(r)), `Could not find a refusal of ${name} saying ${says}: the reader said ${refusals.join(' | ') || 'nothing'}`);
  });
}
plantRoute('a security scan job back on today\'s machine in the queue', SECURITY_SCAN, (t) => t.replace(`runs-on: ${SCAN_QUEUE_2}`, "runs-on: ${{ vars.SCAN_RUNNER_2 || 'ubuntu-latest' }}"), /SCAN_QUEUE_RUNNER_2 read first on merge_group by job plan's machine/);
plantRoute('the queue setting read after today\'s', SECURITY_SCAN, (t) => t.replace(`runs-on: ${SCAN_QUEUE_2}`, "runs-on: ${{ vars.SCAN_RUNNER_2 || github.event_name == 'merge_group' && vars.SCAN_QUEUE_RUNNER_2 || 'ubuntu-latest' }}"), /SCAN_QUEUE_RUNNER_2 read first on merge_group by job plan's machine/);
plantRoute('a queue setting with no fall-through', SECURITY_SCAN, (t) => t.replace(`runs-on: ${SCAN_QUEUE_2}`, "runs-on: ${{ github.event_name == 'merge_group' && vars.SCAN_QUEUE_RUNNER_2 || 'ubuntu-latest' }}"), /job plan on example-scan-2-core with both queue settings empty in the merge queue/);
plantRoute('the CodeQL analysis back on today\'s machine in the queue', WHERE, (t) => t.replace(`runs-on: ${SCAN}`, "runs-on: ${{ matrix.language == 'javascript-typescript' && vars.SCAN_RUNNER_8 || vars.SCAN_RUNNER_2 || 'ubuntu-latest' }}"), /SCAN_QUEUE_RUNNER_8 read first on merge_group by job analyze's machine/);

// ---- A ROBOT'S UPDATE: a newer commit of any action, moved everywhere it is used, is accepted ----
// Dependabot moves an action's commit in the workflow alone. A commit typed in this file refused every
// such update (.github#31 stood red from 17 Dec 2026), so none is: the file under test names its own.
test("a robot's update of an action, moved everywhere it is used, passes with nothing here edited", () => {
  const real = readFile();
  const actions = new Set([...real.matchAll(/uses: ([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@[0-9a-f]{40}/g)].map((m) => m[1]));
  assert.ok(actions.size > 1, `Could not find the actions ${WHERE} uses by commit: ${show([...actions])}`);
  for (const action of actions) {
    const moved = real.replace(new RegExp(`(uses: ${escaped(action)}(?:/[\\w./-]+)?@)[0-9a-f]{40}`, 'g'), `$1${'ab'.repeat(20)}`);
    assert.notEqual(moved, real);
    assert.deepEqual(judgeShared(moved), [], `Could not find an update of ${action} accepted: a commit typed in the test refuses every robot's update`);
  }
});

// ---- KEPT CASES: each plant into the real file must be refused ----
// `says` is one pattern, or a list of them each of which some refusal must match.
function plant(name, change, says) {
  test(`kept case, refused: ${name}`, () => {
    const real = readFile();
    const text = change(real);
    assert.ok(text !== real, `Could not find the place to plant ${name} in ${WHERE}: the plant changed nothing, so this case would prove nothing`);
    const refusals = judgeShared(text);
    assert.ok(refusals.length > 0, `Could not find any refusal of ${name}: the shared scan passed with it`);
    for (const pattern of [says].flat()) {
      assert.ok(refusals.some((r) => pattern.test(r)), `Could not find a refusal of ${name} saying ${pattern}: the reader said ${refusals.join(' | ')}`);
    }
  });
}
// Plants read the text line by line, never by a pattern over the joined text.
// A top key's block, from its line to the next empty or column-zero line, replaced whole.
function replaceTopKey(t, key, lines) {
  const all = t.split('\n');
  const start = all.indexOf(`${key}:`);
  if (start < 0) return t;
  let end = start + 1;
  while (end < all.length && all[end] !== '' && all[end].startsWith(' ')) end++;
  return [...all.slice(0, start), ...lines, ...all.slice(end)].join('\n');
}
// The first line equal to `from` inside job `job` (its id line to the next line at two spaces or
// less, empty lines inside it), replaced by `to`.
function replaceInJob(t, job, from, to) {
  const all = t.split('\n');
  const start = all.indexOf(`  ${job}:`);
  if (start < 0) return t;
  for (let k = start + 1; k < all.length; k++) {
    if (all[k].trim() !== '' && !all[k].startsWith('    ')) break;
    if (all[k] === from) { all[k] = to; return all.join('\n'); }
  }
  return t;
}
const ANALYZE_GRANT = '    permissions:\n      contents: read\n      actions: read\n';
const KEEP_NO_CREDENTIAL = '          persist-credentials: false\n';
const ATOP = (lines) => (t) => t.replace('\npermissions: {}\n', `\n${lines.join('\n')}\n\npermissions: {}\n`);
const SECRET = '${{ secrets.SCAN_TOKEN }}';
// Into the step whose uses: line starts with `action`, after its `with:` line, the given lines.
const intoWith = (action, add) => (t) => {
  const all = t.split('\n');
  const at = all.findIndex((l) => l.trim().startsWith(`uses: ${action}@`));
  if (at < 0 || all[at + 1]?.trim() !== 'with:') return t;
  all.splice(at + 2, 0, ...add);
  return all.join('\n');
};
const inJob = (job, from, to) => (t) => replaceInJob(t, job, from, to);

// The top: exactly name, on, permissions and jobs.
plant('an env: at the top', ATOP(['env:', '  CODEQL_ACTION_EXTRA_OPTIONS: "{}"']), /the workflow's top holding exactly name, on, permissions, jobs/);
plant('defaults: at the top', ATOP(['defaults:', '  run:', '    shell: bash']), /the workflow's top holding exactly/);
plant('concurrency: at the top', ATOP(['concurrency:', '  group: codeql', '  cancel-in-progress: true']), /the workflow's top holding exactly/);
plant('a write at the top', (t) => t.replace('\npermissions: {}\n', '\npermissions: write-all\n'), /no token at the workflow's top/);
plant('a read at the top', (t) => t.replace('\npermissions: {}\n', '\npermissions:\n  contents: read\n'), /no token at the workflow's top/);
plant('a fifth job', (t) => `${t.trimEnd()}\n\n  extra:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n`, /the four jobs find, analyze, upload and complete/);
// A trigger other than workflow_call, and workflow_call's shape.
plant('a pull_request trigger beside workflow_call', (t) => t.replace('on:\n  workflow_call:\n', 'on:\n  pull_request:\n  workflow_call:\n'), /workflow_call as the only trigger/);
plant('push in place of workflow_call', (t) => replaceTopKey(t, 'on', ['on:', '  push:']), /workflow_call as the only trigger/);
plant('an output declared under workflow_call', (t) => t.replace('  workflow_call:\n', '  workflow_call:\n    outputs: {}\n'), /workflow_call holding inputs alone/);
plant('a second input', (t) => t.replace('        type: string\n', '        type: string\n      ref:\n        type: string\n'), /languages as its one input/);
plant('the languages input not required', (t) => t.replace('        required: true\n', '        required: false\n'), /languages as a required string input/);
plant('the languages input with a default', (t) => t.replace('        type: string\n', '        type: string\n        default: "[]"\n'), /languages as a required string input/);
// A secret, read, declared or read whole, on any line GitHub reads.
plant('a secret read by the checkout', inJob('analyze', KEEP_NO_CREDENTIAL.trimEnd(), `${KEEP_NO_CREDENTIAL}          token: ${SECRET}`), /free of secrets in the shared scan \S+: line \d+ reads token: \$\{\{ secrets\.SCAN_TOKEN/);
plant('a secret declared under workflow_call', (t) => t.replace('  workflow_call:\n', '  workflow_call:\n    secrets:\n      SCAN_TOKEN:\n        required: false\n'), /free of secrets in the shared scan \S+: line \d+ reads secrets:/);
plant('the whole secrets context in an env at the top', ATOP(['env:', '  ALL: ${{ toJSON(secrets) }}']), /free of secrets in the shared scan \S+: line \d+ reads ALL: \$\{\{ toJSON\(secrets\) \}\}/);
plant('a secret on a # line inside a | block of upload-artifact\'s input', intoWith('actions/upload-artifact', ['          compression-level: |', `            # ${SECRET}`]), /free of secrets in the shared scan \S+: line \d+ reads # \$\{\{ secrets\.SCAN_TOKEN \}\}/);
// A setting other than the four.
plant('the analysis on the other runner setting', (t) => t.replace(`runs-on: ${SCAN}`, "runs-on: ${{ vars.OTHER_RUNNER_2 || 'ubuntu-latest' }}"), /SCAN_QUEUE_RUNNER_8, SCAN_RUNNER_8, SCAN_QUEUE_RUNNER_2 and SCAN_RUNNER_2 as the only settings it reads in the shared scan \S+: line \d+ reads runs-on: \$\{\{ vars\.OTHER_RUNNER_2/);
plant('another setting read in a step', inJob('analyze', KEEP_NO_CREDENTIAL.trimEnd(), `${KEEP_NO_CREDENTIAL}          ref: \${{ vars.SCAN_REF }}`), /SCAN_QUEUE_RUNNER_8, SCAN_RUNNER_8, SCAN_QUEUE_RUNNER_2 and SCAN_RUNNER_2 as the only settings it reads in the shared scan \S+: line \d+ reads ref: \$\{\{ vars\.SCAN_REF/);
// The analysis's machine, language by language.
const MACHINE_PINNED = new RegExp(`${escaped(SCAN)} as the analysis job's machine`);
plant('the javascript-typescript leg on the 2-core text', inJob('analyze', `    runs-on: ${SCAN}`, `    runs-on: ${SCAN_2}`), [MACHINE_PINNED, /the javascript-typescript analysis on the 8-core scan set, SCAN_RUNNER_8, with both settings set in the shared scan \S+: the javascript analysis runs on the two-core scan machine/]);
plant('every language on the 8-core set', inJob('analyze', `    runs-on: ${SCAN}`, "    runs-on: ${{ vars.SCAN_RUNNER_8 || 'ubuntu-latest' }}"), [MACHINE_PINNED, /the python analysis on example-scan-2-core with both settings set in the shared scan \S+: runs-on reads .*, which gives it example-scan-8-core/]);
plant('another language moved to the 8-core set', inJob('analyze', `    runs-on: ${SCAN}`, `    runs-on: ${SCAN.replaceAll("'javascript-typescript'", "'python'")}`), [MACHINE_PINNED, /the javascript analysis runs on the two-core scan machine/, /the python analysis on example-scan-2-core with both settings set/]);
plant('a machine expression of another shape', inJob('analyze', `    runs-on: ${SCAN}`, "    runs-on: ${{ matrix.language == 'javascript-typescript' && vars.SCAN_RUNNER_8 || 'ubuntu-latest' || vars.SCAN_RUNNER_2 }}"), [MACHINE_PINNED, /a machine choice this test can read for actions/]);
plant('the 8-core set with no fall-through for other languages', inJob('analyze', `    runs-on: ${SCAN}`, "    runs-on: ${{ matrix.language == 'javascript-typescript' && vars.SCAN_RUNNER_8 || vars.SCAN_RUNNER_8 || 'ubuntu-latest' }}"), [MACHINE_PINNED, /the actions analysis on example-scan-2-core with both settings set/, /the javascript-typescript analysis on example-scan-2-core with SCAN_RUNNER_8 empty .*which gives it "?ubuntu-latest/]);
// The analysis job.
plant('a write on the analysis job', (t) => t.replace(ANALYZE_GRANT, `${ANALYZE_GRANT}      security-events: write\n`), /read-only token on the analysis job/);
plant('write-all on the analysis job', (t) => t.replace(ANALYZE_GRANT, '    permissions: write-all\n'), /read-only token on the analysis job/);
plant('a skipped analysis (if: false on the analysis job)', inJob('analyze', `    if: ${ANALYZE_IF}`, '    if: false'), /the analysis waiting on find and running unless find named a run to reuse/);
plant('the analysis without its if:', inJob('analyze', `    if: ${ANALYZE_IF}`, ''), [/the analysis job holding exactly name, needs, if, runs-on/, /the analysis waiting on find and running unless find named a run to reuse .*its if: undefined/]);
plant('the analysis not waiting on find', inJob('analyze', '    needs: find', '    needs: []'), /the analysis waiting on find/);
plant('environment: on the analysis job', (t) => t.replace(ANALYZE_GRANT, `${ANALYZE_GRANT}    environment: scan\n`), /the analysis job holding exactly name, needs, if, runs-on/);
plant('the analysis on a literal GitHub label', inJob('analyze', `    runs-on: ${SCAN}`, '    runs-on: ubuntu-latest'), MACHINE_PINNED);
plant('fail-fast on the analysis', inJob('analyze', '      fail-fast: false', '      fail-fast: true'), /one analysis per language, the strategy exactly/);
plant('a fifth step on the analysis', ((t) => t.replace('          retention-days: 7\n', '          retention-days: 7\n\n      - name: Extra\n        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n')), /the analysis's steps, exactly actions\/checkout/);
plant('env: on a step of the analysis', (t) => t.replace('      - name: Initialize CodeQL\n', '      - name: Initialize CodeQL\n        env:\n          CODEQL_EXTRACTOR_JAVASCRIPT_OPTION_SKIP_TYPES: "true"\n'), /step github\/codeql-action\/init of the analysis holding exactly name, uses, with/);
plant('a checkout keeping its credential', inJob('analyze', KEEP_NO_CREDENTIAL.trimEnd(), '          persist-credentials: true'), /a checkout of one commit keeping no credential/);
plant('a narrower query suite', (t) => t.replace('queries: security-extended', 'queries: security-and-quality-lite'), [/security-extended suite/, /the security-extended suite on every analysis in the shared scan \S+: the scan was narrowed/]);
plant('the query suite dropped', (t) => t.replace('          queries: security-extended\n', ''), [/the security-extended suite on every analysis in the shared scan \S+: the scan was narrowed: init's queries read undefined/]);
plant('javascript-typescript dropped from the scan', (t) => t.replace('  actions | javascript-typescript | python) ;;', '  actions | python) ;;'), [/a guard taking exactly/, /every language it scanned, actions, javascript-typescript, python, still taken in the shared scan \S+: the scan was narrowed: .* refuses \["javascript-typescript"\]/]);
plant('an init config file', intoWith(`${CODEQL}init`, ['          config-file: ./.github/codeql.yml']), /security-extended suite, and nothing else/);
// The inline config: test files left out, and nothing else changed.
const CONFIG_LIST = '            paths-ignore:\n';
plant('queries added to init\'s config', (t) => t.replace(CONFIG_LIST, `            queries:\n              - uses: security-and-quality\n${CONFIG_LIST}`), [/security-extended suite, and nothing else/, /init's config holding paths-ignore alone/]);
plant('a production path left out by init\'s config', (t) => t.replace("              - '**/test_*.py'\n", "              - '**/test_*.py'\n              - '**/src/**'\n"), [/security-extended suite, and nothing else/, /init's config holding paths-ignore alone, .*: it reads .*\*\*\/src\/\*\*/s]);
plant('spec files no longer left out', (t) => t.replace("              - '**/*.spec.*'\n", ''), new RegExp(`init's config leaving out every test file, .*: ${SKIPS_TESTS}: .*\\["\\*\\*/\\*\\.spec\\.\\*"\\] are still scanned`, 's'));
plant('the analyze step uploading on its own', (t) => t.replace('          upload: never\n', '          upload: always\n'), /the analyze step with the category/);
plant('another category on the analyze step', (t) => t.replace(`          category: ${CATEGORY}\n          upload: never`, `          category: /scan:\${{ matrix.language }}\n          upload: never`), /the analyze step with the category \/language:/);
plant('an empty artifact allowed', (t) => t.replace('          if-no-files-found: error\n', '          if-no-files-found: warn\n'), /the results kept as the artifact/);
plant('another input on upload-artifact', intoWith('actions/upload-artifact', ['          overwrite: true']), /the results kept as the artifact .*and nothing else/);
// The upload job.
plant('the upload on the scan machines', inJob('upload', '    runs-on: ubuntu-latest', `    runs-on: ${SCAN}`), /ubuntu-latest, written as a literal label, as the upload job's machine/);
plant('the upload only on a push', inJob('upload', `    if: ${ALL_SUCCEEDED}`, "    if: github.event_name == 'push'"), /the upload running only when every language's analysis succeeded/);
plant('the upload on a partial result', inJob('upload', `    if: ${ALL_SUCCEEDED}`, '    if: ${{ !cancelled() }}'), /the upload running only when every language's analysis succeeded/);
plant('the upload on a skipped analysis with no run named', inJob('upload', `    if: ${ALL_SUCCEEDED}`, "    if: ${{ !cancelled() && (needs.analyze.result == 'success' || needs.analyze.result == 'skipped') }}"), /the upload running only when every language's analysis succeeded, or was skipped for a run find named/);
plant('continue-on-error on the upload job', inJob('upload', '    needs: [find, analyze]', '    needs: [find, analyze]\n    continue-on-error: true'), /the upload job holding exactly name, needs, if/);
plant('the upload without security-events: write', inJob('upload', '      security-events: write', '      security-events: read'), /security-events: write as the upload job's token/);
plant('the upload not waiting on the analysis', inJob('upload', '    needs: [find, analyze]', '    needs: [find]'), /the upload waiting on find and the analysis/);
plant('a matrix on the upload again', inJob('upload', '    needs: [find, analyze]', `    needs: [find, analyze]\n    strategy:\n      fail-fast: false\n      matrix:\n        language: ${LANGUAGES}`), /the upload job holding exactly name, needs, if, runs-on, timeout-minutes, permissions, steps in the shared scan \S+: it holds .*strategy/);
plant('the upload named per language', inJob('upload', `    name: ${UPLOAD_NAME}`, `    name: ${UPLOAD_NAME} (\${{ inputs.languages }})`), /Upload CodeQL results as the upload job's name, one fixed name, whatever languages a caller names/);
plant('a checkout on the upload', (t) => t.replace('      - name: Fetch the results of actions\n', '      - name: Check out\n        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n\n      - name: Fetch the results of actions\n'), /the upload's steps, exactly actions\/download-artifact/);
plant('python\'s upload dropped', (t) => { const all = t.split('\n'); const at = all.indexOf('      - name: Upload the results of python under its category'); if (at < 0) return t; let end = at + 1; while (end < all.length && all[end] !== '') end++; return [...all.slice(0, at), ...all.slice(end + 1)].join('\n'); }, [/the upload's steps, exactly actions\/download-artifact, github\/codeql-action\/upload-sarif, actions\/download-artifact/, /the upload sending, for a caller naming \["python"\], exactly \["\/language:python"\] in turn/, /the scan was narrowed: no upload sends \["python"\]/]);
plant('the upload of python on a push alone', (t) => t.replace(`      - name: Upload the results of python under its category\n        if: ${NAMED('python')}\n`, '      - name: Upload the results of python under its category\n        if: github.event_name == \'push\'\n'), [/the fetch and the upload of python's results running when the caller names python/, /the upload sending, for a caller naming \["python"\], exactly \["\/language:python"\] in turn, .*: it sends \[\]/]);
plant('the upload of python when the caller names actions', (t) => t.replace(`      - name: Upload the results of python under its category\n        if: ${NAMED('python')}\n`, `      - name: Upload the results of python under its category\n        if: ${NAMED('actions')}\n`), /the upload sending, for a caller naming \["actions"\], exactly \["\/language:actions"\] in turn, .*: it sends \["\/language:actions","\/language:python"\]/);
plant('the fetch of actions with no if:', (t) => t.replace(`      - name: Fetch the results of actions\n        if: ${NAMED('actions')}\n`, '      - name: Fetch the results of actions\n'), /step actions\/download-artifact of the upload holding exactly name, if, uses, with/);
plant('another artifact fetched', (t) => t.replace(`          name: codeql-sarif-python\n          path: ${SENT('python')}\n`, `          name: codeql-sarif-actions\n          path: ${SENT('python')}\n`), /the artifact codeql-sarif-python of this run, or of the run find named, fetched by name/);
plant('an older run\'s artifact fetched', inJob('upload', `          run-id: ${FROM_FIND['run-id']}`, '          run-id: 1'), /the artifact codeql-sarif-actions of this run, or of the run find named, fetched by name/);
plant('this run\'s artifact fetched with a token always', inJob('upload', `          github-token: ${FROM_FIND['github-token']}`, '          github-token: ${{ github.token }}'), /the artifact codeql-sarif-actions of this run, or of the run find named, fetched by name/);
plant('another category on upload-sarif', (t) => t.replace(`          sarif_file: ${SENT('python')}\n          category: /language:python\n`, `          sarif_file: ${SENT('python')}\n          category: /scan:python\n`), [/upload-sarif sending python's fetched results .* under the category \/language:python/, /the upload sending, for a caller naming \["python"\], exactly \["\/language:python"\] in turn/]);
plant('python uploaded under the category of actions', (t) => t.replace(`          sarif_file: ${SENT('python')}\n          category: /language:python\n`, `          sarif_file: ${SENT('python')}\n          category: /language:actions\n`), /the upload sending, for a caller naming \["actions","python"\], exactly \["\/language:actions","\/language:python"\] in turn, .*: it sends \["\/language:actions","\/language:actions"\]/);
plant('python\'s upload without its matrix', (t) => t.replace(`          category: /language:python\n          matrix: '${MATRIX_FOR('python')}'\n`, '          category: /language:python\n'), [/upload-sarif sending python's fetched results .* and the matrix \{"language":"python"\}, and nothing else/, /the upload of python's results under the matrix \{"language":"python"\}.*: its matrix reads undefined/]);
plant('python\'s upload under the matrix of actions', (t) => t.replace(`          matrix: '${MATRIX_FOR('python')}'\n`, `          matrix: '${MATRIX_FOR('actions')}'\n`), /the upload of python's results under the matrix \{"language":"python"\}.*: its matrix reads \{"language":"actions"\}/);
plant('python\'s upload under a matrix of two keys', (t) => t.replace(`          matrix: '${MATRIX_FOR('python')}'\n`, `          matrix: '{"language":"python","os":"linux"}'\n`), /the upload of python's results under the matrix \{"language":"python"\}/);
plant('upload-sarif sending another file', (t) => t.replace(`          sarif_file: ${SENT('actions')}\n`, '          sarif_file: results.sarif\n'), /upload-sarif sending actions's fetched results/);
plant('every language fetched into one folder', (t) => { const all = t.split('\n'); const u = all.indexOf('  upload:'); return all.map((l, n) => (n > u && /^ {10}(path|sarif_file): /.test(l) ? l.replace(/codeql-sarif-(actions|javascript-typescript|python)$/, 'codeql-sarif') : l)).join('\n'); }, [/fetched by name, path, .* alone, into \$\{\{ runner\.temp \}\}\/codeql-sarif-python, a folder of its own/, /the upload sending, for a caller naming \["actions","python"\], .*each language's results fetched into a folder of its own/]);
// Pins.
plant('an action by tag', (t) => t.replace(/actions\/checkout@[0-9a-f]{40}/, 'actions/checkout@v7'), /a commit as the ref of actions\/checkout/);
plant('an older CodeQL pin on one action', (t) => t.replace(/(?<=github\/codeql-action\/init@)[0-9a-f]{40}/, '9b3254085494b55a0f7c4c2b3d2d52cc712ce370'), /one commit for CodeQL's actions/);
// The second review: a secret spelled with a YAML escape in a double-quoted value.
const BS = String.fromCharCode(92);
plant('a secret spelled with an escape in a double-quoted step name', (t) => t.replace('      - name: Check out the code\n', `      - name: "Check out \${{ ${BS}x73ecrets.SCAN_TOKEN }}"\n`), /a double-quoted value without a backslash in the shared scan \S+: line \d+ reads - name: "Check out/);
// The languages: the guard first, exactly, taking the three alone.
const GUARD_HEAD = '      - name: Refuse a language this scan does not take';
const withoutGuard = (t) => {
  const all = t.split('\n');
  const at = all.indexOf(GUARD_HEAD);
  if (at < 0) return t;
  let end = at + 1;
  while (end < all.length && all[end] !== '') end++;
  return [...all.slice(0, at), ...all.slice(end + 1)].join('\n');
};
plant('the language guard removed', withoutGuard, /the language guard as the analysis's first step/);
plant('the language guard reading the whole input', (t) => t.replace('          LANGUAGE: ${{ matrix.language }}\n', '          LANGUAGE: ${{ inputs.languages }}\n'), /the language guard as the analysis's first step/);
plant('the language guard reworded', (t) => t.replace('              exit 1\n', '              exit 2\n'), /the language guard as the analysis's first step/);
plant('the language guard taking go', (t) => t.replace('            actions | javascript-typescript | python) ;;\n', '            actions | javascript-typescript | python | go) ;;\n'), /a guard taking exactly actions, javascript-typescript, python in the shared scan \S+: run under bash, the analysis's first step takes \["actions","javascript-typescript","python","go"\]/);
// The paths, by value.
const WORKSPACE = '${{ github.workspace }}/codeql-sarif';
plant('the results kept in the workspace (analyze and upload-artifact as a pair)', (t) => t.replace(`          post-processed-sarif-path: ${SARIF}\n`, `          post-processed-sarif-path: ${WORKSPACE}\n`).replace(`          name: ${ARTIFACT}\n          path: ${SARIF}\n`, `          name: ${ARTIFACT}\n          path: ${WORKSPACE}\n`), [/the analyze step with the category .*its two outputs, \$\{\{ runner\.temp \}\}\/codeql-results and \$\{\{ runner\.temp \}\}\/codeql-sarif/, /the results kept as the artifact .*takes .*github\.workspace/]);
plant('the output in the workspace', (t) => t.replace(`          output: ${RESULTS}\n`, '          output: ${{ github.workspace }}/codeql-results\n'), /the analyze step with the category .*its two outputs/);
plant('the artifact kept from the workspace', ((t) => { const all = t.split('\n'); const at = all.findIndex((l) => l.trim().startsWith('uses: actions/upload-artifact@')); const k = all.findIndex((l, n) => n > at && l === `          path: ${SARIF}`); if (k < 0) return t; all[k] = `          path: ${WORKSPACE}`; return all.join('\n'); }), /the results kept as the artifact/);
plant('the results fetched into and sent from the workspace (download and upload-sarif as a pair)', (t) => { const all = t.split('\n'); const u = all.indexOf('  upload:'); return all.map((l, n) => (n > u ? l.replace('${{ runner.temp }}/codeql-sarif-', '${{ github.workspace }}/codeql-sarif-') : l)).join('\n'); }, [/fetched by name, path, .* alone, into \$\{\{ runner\.temp \}\}\/codeql-sarif-actions/, /upload-sarif sending actions's fetched results .*takes .*github\.workspace/]);
// The third review: the guard written as a folded block, every body line at one
// indent, which GitHub joins into one line so exit 1 is echoed, and the header alone changed.
const foldGuard = (t) => {
  const all = t.split('\n');
  const at = all.findIndex((l) => l.trim() === `- name: ${GUARD_NAME}`);
  const run = all.findIndex((l, n) => n > at && l === '        run: |');
  if (at < 0 || run < 0) return t;
  all[run] = '        run: >';
  for (let k = run + 1; k < all.length && all[k] !== ''; k++) all[k] = `          ${all[k].trim()}`;
  return all.join('\n');
};
plant('the guard as a folded > block', foldGuard, [/the language guard's script written as a literal block \(run: \|\) in the shared scan \S+: its run: line reads run: >/, /a guard taking exactly actions, javascript-typescript, python in the shared scan \S+: run under bash, the analysis's first step takes \["actions","javascript-typescript","python","go"/]);
plant('the guard\'s header as |-', inJob('analyze', '        run: |', '        run: |-'), /the language guard's script written as a literal block \(run: \|\) in the shared scan \S+: its run: line reads run: \|-/);
// The final job, whole.
plant('the final job running only on success', inJob('complete', '    if: ${{ always() }}', '    if: ${{ success() }}'), /the final job running always/);
plant('the final job given a write', inJob('complete', '      security-events: read', '      security-events: write'), /contents: read and security-events: read as the final job's token/);
plant('the final job given actions: read beside its two', inJob('complete', '      security-events: read', '      security-events: read\n      actions: read'), /contents: read and security-events: read as the final job's token/);
plant('the final job with no token', (t) => t.replace('    permissions:\n      contents: read\n      security-events: read\n', '    permissions: {}\n'), /contents: read and security-events: read as the final job's token, and nothing else in the shared scan \S+: it grants \{\}/);
plant('the decision script fetched from the change', inJob('complete', '          ref: ${{ steps.source.outputs.sha }}', '          ref: ${{ github.sha }}'), /the decision script fetched from this workflow's own commit/);
plant('the decision script fetched whole', inJob('complete', '          sparse-checkout: codeql', '          sparse-checkout: .'), /the decision script fetched from this workflow's own commit/);
plant('the decision checkout keeping its credential', inJob('complete', '          persist-credentials: false', '          persist-credentials: true'), /the decision script fetched from this workflow's own commit.*keeping no credential/);
plant('the decision script run with another token', inJob('complete', '          GITHUB_TOKEN: ${{ github.token }}', '          GITHUB_TOKEN: ${{ env.PERSON_TOKEN }}'), /the final job's fourth step/);
plant('the decision script dropped', (t) => t.slice(0, t.lastIndexOf('\n      - name: Refuse a serious alert the base does not have')) + '\n', [/the final job's four steps/, /the final job's fourth step/]);
plant('the source step passing on an empty commit', inJob('complete', '          if [ -z "$SOURCE_SHA" ]; then', '          if false; then'), [/the source step's script exactly/, /the source step refusing an empty job\.workflow_repository or job\.workflow_sha in the shared scan \S+: run under bash, it passes on \[\["example-org\/\.github",""\]\]/]);
plant('the decision checkout by tag', (t) => replaceInJob(t, 'complete', t.match(/^ {8}uses: actions\/checkout@[0-9a-f]{40}.*$/m)[0], '        uses: actions/checkout@v7'), /a commit as the ref of actions\/checkout in the shared scan \S+: it is used at actions\/checkout@v7/);
plant('the final job not waiting on the upload', inJob('complete', '    needs: [find, analyze, upload]', '    needs: [find, analyze]'), /the final job needing find, the analysis and the upload/);
plant('the final job named by its languages', inJob('complete', '    name: CodeQL complete', '    name: CodeQL complete (${{ inputs.languages }})'), /CodeQL complete as the final job's name/);
plant('the final job on another machine', inJob('complete', '    runs-on: ubuntu-latest', '    runs-on: ubuntu-24.04'), /ubuntu-latest, written as a literal label, as the final job's machine/);
plant('continue-on-error on the final job', inJob('complete', '    timeout-minutes: 5', '    timeout-minutes: 5\n    continue-on-error: true'), /the final job complete holding exactly/);
plant('the final job reading another result', inJob('complete', '          UPLOAD: ${{ needs.upload.result }}', '          UPLOAD: success'), /the final job's first step/);
plant('the final job passing on a skipped upload', inJob('complete', '          if [ "$ANALYZE" = success ] && [ "$UPLOAD" = success ]; then', '          if [ "$ANALYZE" = success ] && { [ "$UPLOAD" = success ] || [ "$UPLOAD" = skipped ]; }; then'), [/the final job's script exactly as this test holds it/, /a final job passing only when the analysis and the upload both succeeded, .* in the shared scan \S+: run under bash, it passes on \[\["success","success",""\],\["success","success","7690"\],\["success","skipped",""\],\["success","skipped","7690"\],\["skipped","success","7690"\]\]/]);
plant('the final job passing on a skipped analysis with no run named', inJob('complete', '          if [ "$ANALYZE" = skipped ] && [ -n "$REUSED" ] && [ "$UPLOAD" = success ]; then', '          if [ "$ANALYZE" = skipped ] && [ "$UPLOAD" = success ]; then'), [/the final job's script exactly as this test holds it/, /it passes on \[\["success","success",""\],\["success","success","7690"\],\["skipped","success",""\],\["skipped","success","7690"\]\]/]);
plant('the final job reading no run from find', inJob('complete', '          REUSED: ${{ needs.find.outputs.run }}', '          REUSED: reused'), /the final job's first step, named .*passing the two results and find's run through env alone/);
// The finder.
plant('find on every event', inJob('find', `    if: ${FIND_IF}`, '    if: ${{ always() }}'), /the find job running on a push to the default branch alone/);
plant('a write on the find job', inJob('find', '      contents: read', '      contents: write'), [/actions: read and contents: read as the find job's token, and nothing else/, /the upload job as the only job holding a write in the shared scan \S+: job find grants/]);
plant('find on the scan machines', inJob('find', '    runs-on: ubuntu-latest', `    runs-on: ${SCAN}`), /ubuntu-latest, written as a literal label, as the find job's machine/);
plant('the reuse script fetched from the change', inJob('find', '          ref: ${{ steps.source.outputs.sha }}', '          ref: ${{ github.sha }}'), /the reuse script fetched from this workflow's own commit/);
plant('the reuse script run from the change\'s checkout', inJob('find', `        run: ${REUSE_RUN}`, '        run: node codeql/reuse.mjs'), /the find job's third step, Name the queued run to reuse/);
plant('find\'s source step passing on an empty commit', inJob('find', '          if [ -z "$SOURCE_SHA" ]; then', '          if false; then'), [/the find job's first step/, /the find job's source step refusing an empty job\.workflow_repository or job\.workflow_sha in the shared scan \S+: run under bash, it passes on \[\["example-org\/\.github",""\]\]/]);
plant('find\'s output naming a run by hand', inJob('find', '      run: ${{ steps.reuse.outputs.run }}', "      run: '7690'"), /the find job's one output/);
plant('${{ }} in the final job\'s script', inJob('complete', '          if [ "$ANALYZE" = success ] && [ "$UPLOAD" = success ]; then', '          if [ "${{ needs.analyze.result }}" = success ] && [ "$UPLOAD" = success ]; then'), /the final job's script free of \$\{\{ \}\}/);
plant('the final job\'s header as |-', inJob('complete', '        run: |', '        run: |-'), /the final job's script written as a literal block \(run: \|\) in the shared scan \S+: its run: line reads run: \|-/);
// The fourth note: a double-quoted value never closed is refused by name.
plant('a double-quoted value not closed on its line', (t) => t.replace('      - name: Check out the code\n', '      - name: "Check out the code\n'), /Could not find a reading of \S+: Missing closing "quote at line \d+/);

// The trusted publishers: the step, its pack and the option naming it.
const TRUST_HEAD = `      - name: ${TRUST_NAME}`;
// The trusted-publisher step's lines, from its name line to the empty line after it: [start, end).
const trustBlock = (all) => {
  const at = all.indexOf(TRUST_HEAD);
  if (at < 0) return null;
  let end = at + 1;
  while (end < all.length && all[end] !== '') end++;
  return [at, end];
};
const withoutTrust = (t) => {
  const all = t.split('\n');
  const b = trustBlock(all);
  return b ? [...all.slice(0, b[0]), ...all.slice(b[1] + 1)].join('\n') : t;
};
// The step moved to just before the analyze step, after the checkout.
const trustAfterCheckout = (t) => {
  const all = t.split('\n');
  const b = trustBlock(all);
  if (!b) return t;
  const block = all.slice(b[0], b[1]);
  const rest = [...all.slice(0, b[0]), ...all.slice(b[1] + 1)];
  const at = rest.indexOf('      - name: Perform CodeQL analysis');
  if (at < 0) return t;
  const lead = rest[at - 1]?.trim().startsWith('#') ? rest.slice(0, at).findLastIndex((l) => !l.trim().startsWith('#')) + 1 : at;
  return [...rest.slice(0, lead), ...block, '', ...rest.slice(lead)].join('\n');
};
const trustLine = (from, to) => (t) => {
  const all = t.split('\n');
  const b = trustBlock(all);
  if (!b) return t;
  const k = all.findIndex((l, n) => n >= b[0] && n < b[1] && l.trim() === from);
  if (k < 0) return t;
  all[k] = to === null ? null : `${all[k].match(/^ */)[0]}${to}`;
  return all.filter((l) => l !== null).join('\n');
};
const EXTRA_LINE = `          CODEQL_ACTION_EXTRA_OPTIONS: ${EXTRA_OPTIONS}`;
const extraAs = (value) => (t) => t.replace(`${EXTRA_LINE}\n`, `          CODEQL_ACTION_EXTRA_OPTIONS: ${value}\n`);
plant('the trusted-publisher step removed', withoutTrust, /the trusted-publisher step as the analysis's second step/);
plant('the trusted-publisher step after the checkout', trustAfterCheckout, [/the trusted-publisher step as the analysis's second step, before the checkout/, /the analysis's steps, exactly actions\/checkout/]);
plant('the trusted-publisher step for every language', trustLine(`if: ${ACTIONS_ONLY}`, 'if: ${{ always() }}'), [/the trusted-publisher step running for actions alone/, /running for actions and no other language in the shared scan \S+: its if: runs it for \[\]/]);
plant('the trusted-publisher step without its condition', trustLine(`if: ${ACTIONS_ONLY}`, null), [/the trusted-publisher step as the analysis's second step.*holding exactly name, if, run/, /the trusted-publisher step running for actions alone/]);
plant('the trusted-publisher step for python', trustLine(`if: ${ACTIONS_ONLY}`, "if: ${{ matrix.language == 'python' }}"), /running for actions and no other language in the shared scan \S+: its if: runs it for \["python"\]/);
plant('a token handed to the trusted-publisher step', trustLine(`if: ${ACTIONS_ONLY}`, `if: ${ACTIONS_ONLY}\n        env:\n          GH_TOKEN: \${{ github.token }}`), /the trusted-publisher step as the analysis's second step.*holding exactly name, if, run in the shared scan \S+: the second step reads .*GH_TOKEN/);
plant('a token read in the trusted-publisher step\'s script', trustLine('mkdir -p "$pack/models"', 'mkdir -p "$pack/models" && echo "${{ github.token }}" > /dev/null'), /the trusted-publisher step's script free of \$\{\{ \}\} and of any token/);
plant('another owner trusted', trustLine(MODEL_LINE, MODEL_LINE.replace('[["dazzer-io"]]', '[["dazzer-io"], ["octodemo"]]')), /the one data row \["dazzer-io"\] in trustedActionsOwnerDataModel in the shared scan \S+: its data reads \[\["dazzer-io"\],\["octodemo"\]\]/);
plant('every owner trusted in place of dazzer-io', trustLine(MODEL_LINE, MODEL_LINE.replace('[["dazzer-io"]]', '[[""]]')), /the one data row \["dazzer-io"\]/);
plant('the data added to another list', trustLine(MODEL_LINE, MODEL_LINE.replace(TRUSTED_LIST, 'immutableActionsDataModel')), /one data extension in \S+, adding to trustedActionsOwnerDataModel of codeql\/actions-all/);
plant('the pack extending another language', trustLine(`extensionTargets: {${PACK_TARGET}: '*'}`, "extensionTargets: {codeql/javascript-all: '*'}"), /the pack's extension target, codeql\/actions-all alone in the shared scan \S+: its extensionTargets: reads \{codeql\/javascript-all: '\*'\}/);
plant('the pack under another name', trustLine(`name: ${PACK_NAME}`, 'name: shared-scan/other-publishers'), /the pack's name, shared-scan\/trusted-publishers in the shared scan \S+: its name: reads shared-scan\/other-publishers/);
plant('the pack written as a query pack', trustLine('library: true', 'library: false'), /the pack \S+ holding exactly name, version, library, extensionTargets, dataExtensions, version 1\.0\.0, library: true/);
plant('the pack written into the working folder', trustLine(`pack="$HOME/${PACK_DIR}"`, `pack="./${PACK_DIR}"`), /exactly the two files of the pack written, .*it leaves .* in the working folder/);
plant('the leftover pack files kept', trustLine('rm -rf "$pack"', null), /exactly the two files of the pack written, .*it leaves \[[^\]]*leftover\.model\.json/);
plant('a line of the pack indented further', trustLine('library: true', '  library: true'), /the trusted-publisher step's script with every line at one indent/);
plant('the trusted-publisher step\'s header as |-', trustLine('run: |', 'run: |-'), /the trusted-publisher step's script written as a literal block \(run: \|\) in the shared scan \S+: its run: line reads run: \|-/);
// A pinned text as a pattern, its every special character escaped; and the refusal of one
// language's option, saying what CODEQL_ACTION_EXTRA_OPTIONS gives it (a pattern's own words).
const lit = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const optionRefused = (l, gives) => new RegExp(`the option ${lit(OPTION_FOR[l])} for ${l} in the shared scan \\S+: CODEQL_ACTION_EXTRA_OPTIONS gives ${gives}`);
const OMITS_NONE = `, which leaves out ${NO_DATABASE_PACKS}\\.$`;
// The refusal of a value this test could not read, saying only that.
const unreadRefused = (l) => new RegExp(`the option ${lit(OPTION_FOR[l])} for ${l} in the shared scan \\S+: CODEQL_ACTION_EXTRA_OPTIONS holds, for ${l}, a value this test could not read\\.$`);
plant('the option for every language', extraAs(`'${EXTRA}'`), [/the analyze step's env exactly CODEQL_ACTION_EXTRA_OPTIONS/, optionRefused('javascript-typescript', `${lit(EXTRA)} for javascript-typescript, so database run-queries takes ${lit(`["--model-packs=${PACK_NAME}@${PACK_VERSION}","${NO_DATABASE_PACKS}"]`)}\\.$`), optionRefused('python', lit(EXTRA))]);
plant('the option for python as well', extraAs(EXTRA_OPTIONS.replace("matrix.language == 'actions'", "matrix.language != 'javascript-typescript'")), [/the analyze step's env exactly CODEQL_ACTION_EXTRA_OPTIONS/, unreadRefused('actions'), unreadRefused('python')]);
plant('the option empty for every language', extraAs("''"), [optionRefused('actions', `an empty value for actions, so database run-queries takes \\[\\]${OMITS_NONE}`), optionRefused('javascript-typescript', 'an empty value'), optionRefused('python', 'an empty value')]);
plant('the option naming another version', extraAs(EXTRA_OPTIONS.replace(`@${PACK_VERSION}`, '@1.0.1')), [optionRefused('actions', lit(EXTRA.replace(`@${PACK_VERSION}`, '@1.0.1'))), /the option naming the pack the trusted-publisher step writes, shared-scan\/trusted-publishers@1\.0\.0 in the shared scan \S+: for actions it names shared-scan\/trusted-publishers@1\.0\.1/]);
plant('the option passing --additional-packs', extraAs(EXTRA_OPTIONS.replace('["--model-packs=', '["--additional-packs=/tmp/trusted","--model-packs=')), [/a scan free of --additional-packs in the shared scan \S+: line \d+ reads CODEQL_ACTION_EXTRA_OPTIONS/, /the analyze step's env exactly/]);
plant('the option removed', (t) => t.replace(`        env:\n${EXTRA_LINE}\n`, ''), [/step github\/codeql-action\/analyze of the analysis holding exactly name, uses, env, with/, optionRefused('actions', 'an empty value'), optionRefused('python', `an empty value for python, so database run-queries takes \\[\\]${OMITS_NONE}`)]);
// --no-database-extension-packs for every language: each half of the option as it
// stood before alone, and the option's other ways of losing it.
const BEFORE_ACTIONS = `{"database":{"run-queries":["--model-packs=${PACK_NAME}@${PACK_VERSION}"]}}`;
plant('the option for actions without --no-database-extension-packs, as before', extraAs(EXTRA_OPTIONS.replace(`,"${NO_DATABASE_PACKS}"`, '')), optionRefused('actions', `${lit(BEFORE_ACTIONS)} for actions, so database run-queries takes ${lit(`["--model-packs=${PACK_NAME}@${PACK_VERSION}"]`)}${OMITS_NONE}`));
plant('the option empty for javascript-typescript and python, as before', extraAs(EXTRA_OPTIONS.replace(`|| '${EXTRA_OTHER}'`, "|| ''")), [optionRefused('javascript-typescript', `an empty value for javascript-typescript, so database run-queries takes \\[\\]${OMITS_NONE}`), optionRefused('python', `an empty value for python, so database run-queries takes \\[\\]${OMITS_NONE}`)]);
plant('the option for actions without the trusted publishers', extraAs(EXTRA_OPTIONS.replace(`'${EXTRA}'`, `'${EXTRA_OTHER}'`)), [optionRefused('actions', `${lit(EXTRA_OTHER)} for actions, so database run-queries takes ${lit(`["${NO_DATABASE_PACKS}"]`)}\\.$`), /the option naming the pack the trusted-publisher step writes, shared-scan\/trusted-publishers@1\.0\.0 in the shared scan \S+: for actions it names \{"database"/]);
plant('the option for python handed to another command', extraAs(EXTRA_OPTIONS.replace(`|| '${EXTRA_OTHER}'`, `|| '${EXTRA_OTHER.replace('run-queries', 'interpret-results')}'`)), optionRefused('python', `${lit(EXTRA_OTHER.replace('run-queries', 'interpret-results'))} for python, so database run-queries takes \\[\\]${OMITS_NONE}`));
plant('the option misspelled for python', extraAs(EXTRA_OPTIONS.replace(`|| '${EXTRA_OTHER}'`, `|| '${EXTRA_OTHER.replace(NO_DATABASE_PACKS, '--no-database-extension-pack')}'`)), optionRefused('python', `${lit(EXTRA_OTHER.replace(NO_DATABASE_PACKS, '--no-database-extension-pack'))} for python, so database run-queries takes \\["--no-database-extension-pack"\\]${OMITS_NONE}`));
// A value JSON.parse cannot read (a trailing comma in the list): refused by its exact text, and
// said to be no JSON this test can read, never a reading of what run-queries takes.
const TRAILING_COMMA = EXTRA_OTHER.replace(`"${NO_DATABASE_PACKS}"]`, `"${NO_DATABASE_PACKS}",]`);
plant('the option for python with a trailing comma, no JSON', extraAs(EXTRA_OPTIONS.replace(`|| '${EXTRA_OTHER}'`, `|| '${TRAILING_COMMA}'`)), optionRefused('python', `${lit(TRAILING_COMMA)} for python, which is not JSON this test can read, so what database run-queries takes is not read here\\.$`));
plant('another variable beside the option', (t) => t.replace(`${EXTRA_LINE}\n`, `${EXTRA_LINE}\n          CODEQL_ACTION_DEBUG: true\n`), /the analyze step's env exactly CODEQL_ACTION_EXTRA_OPTIONS/);
plant('the option on init in place of analyze', (t) => t.replace(`        env:\n${EXTRA_LINE}\n`, '').replace('      - name: Initialize CodeQL\n', `      - name: Initialize CodeQL\n        env:\n${EXTRA_LINE}\n`), [/step github\/codeql-action\/init of the analysis holding exactly name, uses, with/, /the analyze step's env exactly/]);

// The reader.
plant('a key written twice', (t) => t.replace('          upload: never\n', '          upload: never\n          upload: always\n'), /Could not find a reading of \S+: Map keys must be unique at line \d+/);

// ---- THE DECISION SCRIPT, codeql/decide.mjs, against a stand-in code-scanning API ----
// The script runs as the final job runs it, `node codeql/decide.mjs`, with the run's context in
// its environment and GITHUB_API_URL pointing at a server on this machine that answers as
// GitHub's code-scanning API does: the analyses of a ref, and its open alerts two to a page, each
// page but the last linking the next. Nothing reaches the network.

const DECIDE = fileURLToPath(new URL('../codeql/decide.mjs', import.meta.url));
const REPO = 'example-org/example-repo';
const TOKEN = 'stand-in-token';
const PAGE = 2;
const PR_REF = 'refs/pull/41/merge';
const MAIN = 'refs/heads/main';
const QUEUE_REF = 'refs/heads/gh-readonly-queue/main/pr-41-0123456789abcdef0123456789abcdef01234567';
const SHA = 'a'.repeat(40);
const PR_EVENT = { pull_request: { number: 41, base: { ref: 'main' } }, repository: { default_branch: 'main' } };
const QUEUE_EVENT = { merge_group: { head_ref: QUEUE_REF, base_ref: MAIN, head_sha: SHA }, repository: { default_branch: 'main' } };
const alert = (number, { security, severity = 'warning', rule = `js/rule-${number}`, file = `src/file-${number}.js`, line = number } = {}) => ({
  number, state: 'open',
  rule: { id: rule, severity, ...(security ? { security_severity_level: security } : {}) },
  most_recent_instance: { ref: 'stand-in', state: 'open', location: { path: file, start_line: line } },
});
const HIGH = alert(7, { security: 'high', severity: 'warning', rule: 'js/sql-injection', file: 'src/query.js', line: 12 });

// The stand-in API. `alerts` and `analyses` map a ref to its list; `answer` may replace any
// answer, given the request's path, ref, query and own address: { status, body, link }.
function standIn({ alerts = {}, analyses = {}, answer = () => null }) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const self = `http://127.0.0.1:${server.address().port}${req.url}`;
    const url = new URL(self);
    seen.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.authorization });
    const ref = url.searchParams.get('ref');
    const send = (status, body, link) => {
      res.writeHead(status, { 'content-type': 'application/json', ...(link ? { link } : {}) });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const over = answer(url.pathname, ref, url.searchParams, self);
    if (over) return send(over.status ?? 200, over.body ?? [], over.link);
    if (url.pathname === `/repos/${REPO}/code-scanning/analyses`) return send(200, analyses[ref] ?? []);
    if (url.pathname === `/repos/${REPO}/code-scanning/alerts`) {
      const all = (alerts[ref] ?? []).filter((a) => a.state === url.searchParams.get('state'));
      const page = Number(url.searchParams.get('page') || 1);
      const next = new URL(url);
      next.searchParams.set('page', String(page + 1));
      const more = page * PAGE < all.length;
      return send(200, all.slice((page - 1) * PAGE, page * PAGE), more ? `<${next.href}>; rel="next"` : undefined);
    }
    return send(404, { message: 'Not Found' });
  });
  return { server, seen };
}

const ANALYSED = { [PR_REF]: [{ id: 1, ref: PR_REF, commit_sha: SHA }], [MAIN]: [{ id: 2, ref: MAIN }], [QUEUE_REF]: [{ id: 3, ref: QUEUE_REF, commit_sha: SHA }] };

async function decideAgainst({ eventName = 'pull_request', event = PR_EVENT, ref = PR_REF, alerts = {}, analyses = ANALYSED, answer }) {
  const { server, seen } = standIn({ alerts, analyses, answer });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeql-decide-'));
  const eventPath = path.join(dir, 'event.json');
  fs.writeFileSync(eventPath, JSON.stringify(event));
  try {
    const child = spawn(process.execPath, [DECIDE], {
      env: {
        PATH: process.env.PATH, GITHUB_TOKEN: TOKEN, GITHUB_REPOSITORY: REPO, GITHUB_EVENT_NAME: eventName,
        GITHUB_EVENT_PATH: eventPath, GITHUB_REF: ref, GITHUB_SHA: SHA, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const status = await new Promise((ok) => child.on('close', ok));
    return { status, out, seen };
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const refused = (r, what) => assert.equal(r.status, 1, `Could not find ${what} refused: the check exited ${r.status} and said ${r.out}`);
const passed = (r, what) => assert.equal(r.status, 0, `Could not find ${what} passed: the check exited ${r.status} and said ${r.out}`);

test('decide: a high alert open on the pull request and not on its base turns the check red, naming it', async () => {
  const r = await decideAgainst({ alerts: { [PR_REF]: [alert(1), HIGH], [MAIN]: [alert(1)] } });
  refused(r, 'the new serious finding #7, a high alert open on the pull request and not on main,');
  assert.match(r.out, /new serious finding #7 js\/sql-injection \(high\) at src\/query\.js:12/, `Could not find the new serious finding named with its number, rule, path and line: the check said ${r.out}`);
});

test('decide: a critical alert on a later page and an error-level alert are refused too', async () => {
  const crit = alert(9, { security: 'critical', file: 'src/late.js' });
  const err = alert(10, { severity: 'error', rule: 'js/not-security' });
  const r = await decideAgainst({ alerts: { [PR_REF]: [alert(1), alert(2), alert(3), crit, err], [MAIN]: [alert(1)] } });
  refused(r, 'the new serious finding #9 (critical, on the third page) and #10 (severity error)');
  assert.match(r.out, /new serious finding #9 \S+ \(critical\) at src\/late\.js:9/, `Could not find the new serious finding #9 on a later page: the check said ${r.out}`);
  assert.match(r.out, /new serious finding #10 js\/not-security \(error\)/, `Could not find the new serious finding #10 of severity error: the check said ${r.out}`);
  const pages = r.seen.filter((s) => s.path.endsWith('/alerts') && s.query.ref === PR_REF).length;
  assert.equal(pages, 3, `the pull request's five alerts, two to a page, are three pages; the check read ${pages}`);
});

test('decide: a high alert already open on the base passes, named as a notice', async () => {
  const r = await decideAgainst({ alerts: { [PR_REF]: [HIGH], [MAIN]: [HIGH, alert(2)] } });
  passed(r, 'a high alert open on main as well');
  assert.match(r.out, /::notice title=CodeQL complete::serious alert #7 /, `the alert already on the base is named as a notice: ${r.out}`);
});

test('decide: a new warning and a new medium alert pass', async () => {
  const r = await decideAgainst({ alerts: { [PR_REF]: [alert(3), alert(4, { security: 'medium' }), alert(5, { severity: 'note', security: 'low' })], [MAIN]: [] } });
  passed(r, 'a new warning, a new medium and a new low alert');
});

test('decide: every request reads open CodeQL alerts with the run\'s own token, a hundred to a page', async () => {
  const r = await decideAgainst({ alerts: { [PR_REF]: [alert(1)], [MAIN]: [alert(1)] } });
  passed(r, 'one warning on both');
  assert.ok(r.seen.length > 0 && r.seen.every((s) => s.auth === `Bearer ${TOKEN}`), `every request carries the run's token: ${JSON.stringify(r.seen)}`);
  const lists = r.seen.filter((s) => s.path === `/repos/${REPO}/code-scanning/alerts`);
  assert.deepEqual(lists.map((s) => s.query.ref).sort(), [MAIN, PR_REF].sort(), `the alerts of the pull request's merge ref and of its base: ${JSON.stringify(lists)}`);
  assert.ok(lists.every((s) => s.query.state === 'open' && s.query.per_page === '100' && s.query.tool_name === 'CodeQL'), `state=open, per_page=100 and tool_name=CodeQL on each list: ${JSON.stringify(lists)}`);
  const judged = r.seen.find((s) => s.path.endsWith('/analyses') && s.query.ref === PR_REF);
  assert.equal(judged?.query.sha, SHA, `the judged ref's analysis is read at the judged commit: ${JSON.stringify(r.seen)}`);
});

test('decide: a merge-queue copy is read at its gh-readonly-queue ref against the queue\'s base', async () => {
  const red = await decideAgainst({ eventName: 'merge_group', event: QUEUE_EVENT, ref: QUEUE_REF, alerts: { [QUEUE_REF]: [HIGH], [MAIN]: [] } });
  refused(red, 'the new serious finding #7 on the queue copy');
  assert.match(red.out, new RegExp(`new serious finding #7 .*open on ${lit(QUEUE_REF)} and not on ${lit(MAIN)}`), `Could not find the queue copy's new serious finding against main: ${red.out}`);
  const green = await decideAgainst({ eventName: 'merge_group', event: QUEUE_EVENT, ref: QUEUE_REF, alerts: { [QUEUE_REF]: [HIGH], [MAIN]: [HIGH] } });
  passed(green, 'a high alert on the queue copy already open on main');
  const refs = green.seen.filter((s) => s.path.endsWith('/alerts')).map((s) => s.query.ref).sort();
  assert.deepEqual(refs, [MAIN, QUEUE_REF].sort(), `the queue copy's alerts are read at its own ref and main's: ${JSON.stringify(green.seen)}`);
});

// A pull request stacked on another branch: its base is a branch no scan ran on, so code scanning
// stores no analysis for it. The check then judges the pull request against the default branch.
const STACKED_BASE = 'refs/heads/feature-x';
const STACKED_EVENT = { pull_request: { number: 41, base: { ref: 'feature-x' } }, repository: { default_branch: 'main' } };
const alertRefs = (r) => r.seen.filter((s) => s.path.endsWith('/alerts')).map((s) => s.query.ref).sort();

test('decide: a pull request on a base with no stored analysis is judged against the default branch', async () => {
  const r = await decideAgainst({ event: STACKED_EVENT, alerts: { [PR_REF]: [alert(1), HIGH], [MAIN]: [HIGH] } });
  assert.equal(r.status, 0, `a pull request stacked on an unscanned branch failed because no analysis was stored for its base; the check exited ${r.status} and said ${r.out}`);
  assert.match(r.out, new RegExp(`::notice title=CodeQL complete::no CodeQL analysis is stored for the base ${lit(STACKED_BASE)}, so .*${lit(MAIN)}`), `the check names the base it could not read and the default branch it read instead: ${r.out}`);
  assert.deepEqual(alertRefs(r), [MAIN, PR_REF].sort(), `the alerts of the merge ref and of the default branch, never of the unscanned base: ${JSON.stringify(r.seen)}`);
});

test('decide: a new serious finding on a stacked pull request still turns the check red against the default branch', async () => {
  const r = await decideAgainst({ event: STACKED_EVENT, alerts: { [PR_REF]: [HIGH], [MAIN]: [] } });
  refused(r, 'the new serious finding #7 on a stacked pull request, not open on main,');
  assert.match(r.out, new RegExp(`new serious finding #7 .*open on ${lit(PR_REF)} and not on ${lit(MAIN)}`), `the finding is named against main: ${r.out}`);
});

test('decide: a stacked pull request whose base and default branch both have no analysis fails closed', async () => {
  const r = await decideAgainst({ event: STACKED_EVENT, analyses: { [PR_REF]: ANALYSED[PR_REF] }, alerts: { [PR_REF]: [alert(1)] } });
  refused(r, 'a stacked pull request with no analysis on its base or on main, read as unknown,');
  assert.match(r.out, new RegExp(`no CodeQL analysis is stored for the base ${lit(STACKED_BASE)} nor for the default branch ${lit(MAIN)}`), `the check names both refs it could not read: ${r.out}`);
  assert.match(r.out, /the findings are unknown, so this check fails/, `the check says the findings are unknown: ${r.out}`);
});

test('decide: a stacked pull request whose base has its own analysis is judged against that base', async () => {
  const analyses = { ...ANALYSED, [STACKED_BASE]: [{ id: 4, ref: STACKED_BASE }] };
  const r = await decideAgainst({ event: STACKED_EVENT, analyses, alerts: { [PR_REF]: [HIGH], [STACKED_BASE]: [HIGH], [MAIN]: [] } });
  passed(r, 'a high alert already open on the scanned base branch');
  assert.deepEqual(alertRefs(r), [PR_REF, STACKED_BASE].sort(), `the alerts of the merge ref and of its own base: ${JSON.stringify(r.seen)}`);
});

// Unreadable: each fails closed, saying why, whatever the alerts would have said.
const firstPage = (q) => !q.get('page');
const unreadable = [
  ['an alerts list answered 403', { answer: (p, ref) => (p.endsWith('/alerts') && ref === PR_REF ? { status: 403, body: { message: 'Resource not accessible by integration' } } : null) }, /GitHub answered 403 \(Resource not accessible by integration\)/],
  ['the base\'s alerts answered 500', { answer: (p, ref) => (p.endsWith('/alerts') && ref === MAIN ? { status: 500, body: {} } : null) }, /alerts of refs\/heads\/main: GitHub answered 500/],
  ['an alerts list that is not JSON', { answer: (p) => (p.endsWith('/alerts') ? { body: '<html>' } : null) }, /the answer is not JSON/],
  ['an alerts answer that is no list', { answer: (p) => (p.endsWith('/alerts') ? { body: { message: 'ok' } } : null) }, /the answer is not a list/],
  ['a next link to another host', { answer: (p, ref, q) => (p.endsWith('/alerts') && ref === PR_REF && firstPage(q) ? { body: [], link: '<https://elsewhere.example/repos/x/code-scanning/alerts?page=2>; rel="next"' } : null) }, /leaves http:\/\/127\.0\.0\.1:\d+, so it is not followed/],
  ['a next link that does not parse', { answer: (p, ref) => (p.endsWith('/alerts') && ref === PR_REF ? { body: [], link: '<http://[::1>; rel="next"' } : null) }, /a broken next link, http:\/\/\[::1/],
  ['a next link to the same page', { answer: (p, ref, q, self) => (p.endsWith('/alerts') && ref === PR_REF ? { body: [], link: `<${self}>; rel="next"` } : null) }, /repeats a page already read/],
  ['no analysis of the judged commit', { analyses: { [MAIN]: ANALYSED[MAIN] } }, /no CodeQL analysis of a{40} is stored for refs\/pull\/41\/merge/],
  ['no analysis on the base', { analyses: { [PR_REF]: ANALYSED[PR_REF] } }, /no CodeQL analysis is stored for the base refs\/heads\/main/],
  ['an analyses list answered 404', { answer: (p) => (p.endsWith('/analyses') ? { status: 404, body: { message: 'no analysis found' } } : null) }, /GitHub answered 404 \(no analysis found\)/],
];
for (const [name, given, says] of unreadable) {
  test(`decide: ${name} fails closed, saying why`, async () => {
    const r = await decideAgainst({ alerts: { [PR_REF]: [alert(1)], [MAIN]: [alert(1)] }, ...given });
    refused(r, `${name}, read as unknown,`);
    assert.match(r.out, says, `the check says why: ${r.out}`);
    assert.match(r.out, /the findings are unknown, so this check fails/, `the check says the findings are unknown: ${r.out}`);
  });
}

test('decide: an event naming no pull request fails closed', async () => {
  const r = await decideAgainst({ event: { repository: { default_branch: 'main' } } });
  refused(r, 'a pull_request event with no pull request, read as unknown,');
  assert.match(r.out, /names no pull request number or base branch/, `the check says why: ${r.out}`);
});
