// Security scan's decision over recorded scanner outputs (test/fixtures/scan-outputs.json).
// No network: every output the decision reads is in the fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import {
  decide, summary, annotations, readMode, readNative, readAccepted, allowGhsas,
  requiredOutputs, fromCvss, fromWord, blocks, OPEN_SOURCE_OUTPUTS,
  readRemovedLockfiles, isLockfile, EVERY_DEPENDENCY_FILE_REMOVED, DEPENDENCY_FILES_REMOVED, cell,
  escapeProperty,
} from '../security-scan/decide.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'scan-outputs.json'), 'utf8'));
const DECIDE = path.join(here, '..', 'security-scan', 'decide.mjs');

// Said only when a check goes red on a critical finding that passed in blocking mode.
const CRITICAL_PASSED = 'a critical finding did not block in blocking mode';
// Said only when a check goes red on a finding that blocked though it should not.
const WRONGLY_BLOCKED = 'a finding the change may carry blocked the scan';
// Said only when a check goes red on a high finding or unreadable output that passed.
const MISSED = 'a finding that should block did not block the scan';
// Said only when a check goes red on a change that removed dependency files and passed.
const HIDDEN = 'a change hid its dependencies from the scan';
// Said only when a check goes red on removing every dependency file being something no record clears.
const UNACCEPTABLE = 'a change retiring its last dependency file cannot be accepted';

function outputOf(key) {
  const o = fixture.outputs[key];
  assert.ok(o, `the fixture has no output named "${key}"`);
  return { exit: o.exit, text: 'body' in o ? JSON.stringify(o.body) : o.text };
}

// The day every scenario is decided on, and the end day the fixture's entries carry: the fixture
// lists name no end, so each entry is read as accepted until LIVE_UNTIL, held to TODAY.
const TODAY = '2026-12-01';
const LIVE_UNTIL = '2099-12-31';
function liveList(entries) {
  return entries.map((e) => ('expires' in e ? e : { ...e, expires: LIVE_UNTIL }));
}

function inputOf(name) {
  const s = fixture.scenarios[name];
  assert.ok(s, `the fixture has no scenario named "${name}"`);
  const outputs = {};
  for (const [slot, key] of Object.entries(s.outputs)) outputs[slot] = outputOf(key);
  let accepted = null;
  if (s.accepted) accepted = JSON.stringify(liveList(fixture.accepted[s.accepted]));
  if (s.acceptedText !== undefined) accepted = s.acceptedText;
  return { s, input: { mode: s.mode, native: s.native, accepted, outputs, today: TODAY } };
}

function check(name) {
  const { s, input } = inputOf(name);
  const d = decide(input);
  const blockingIds = d.findings.filter((f) => f.blocks).map((f) => f.id);
  const hasCritical = d.findings.some((f) => f.severity === 'critical' && f.isNew && !f.accepted);
  const why = `"${name}": ${JSON.stringify({ result: d.result, blockingIds, errors: d.errors, notes: d.notes })}`;
  if (s.expect.result === 'fail') {
    assert.equal(d.result, 'fail',
      `${hasCritical && d.mode === 'blocking' ? CRITICAL_PASSED : MISSED}: ${why}`);
  } else {
    assert.equal(d.result, 'pass', `${WRONGLY_BLOCKED}: ${why}`);
  }
  assert.deepEqual(blockingIds, s.expect.blocking,
    `${s.expect.blocking.length > blockingIds.length ? MISSED : WRONGLY_BLOCKED}: ${why}`);
  assert.equal(d.wouldBlock, s.expect.wouldBlock, why);
  if (s.expect.findings !== undefined) assert.equal(d.findings.length, s.expect.findings, why);
  if (s.expect.errors !== undefined) assert.equal(d.errors.length, s.expect.errors, why);
  if (s.expect.mode) assert.equal(d.mode, s.expect.mode, why);
  if (s.expect.annotation) assert.equal(d.annotation, s.expect.annotation, why);
  if (s.expect.note) assert.ok(d.notes.some((n) => n.includes(s.expect.note)), `"${name}" never says "${s.expect.note}": ${why}`);
  if (s.expect.acceptedBy) assert.equal(d.findings[0].accepted, s.expect.acceptedBy, why);
  if (s.expect.severity) assert.equal(d.findings[0].severity, s.expect.severity, why);
  return d;
}

test('every scenario in the fixture is checked here', () => {
  const named = new Set(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8')
    .match(/check\('([^']+)'\)/g).map((m) => m.slice(7, -2)));
  for (const name of Object.keys(fixture.scenarios)) {
    assert.ok(named.has(name), `the scenario "${name}" is in the fixture but no test checks it`);
  }
});

// ---------- the dependency review (native branch) ----------

test('a runtime high the change adds blocks in blocking mode', () => {
  check('native: a runtime high added, blocking');
});

test('a runtime high the change adds passes in advisory mode, with the would-block annotation last', () => {
  const d = check('native: a runtime high added, advisory');
  const lines = annotations(d);
  assert.equal(lines.at(-1), '::warning title=security-scan::security-scan would block: 1');
  assert.match(summary(d), /Prototype pollution in harbor-lane-parser/);
  assert.match(summary(d), /security-scan would block: 1/);
});

test('a runtime critical the change adds blocks in blocking mode', () => {
  const d = check('native: a runtime critical added, blocking');
  assert.equal(annotations(d).at(-1), '::error title=security-scan::security-scan blocks: 1');
});

test('a development-scope high does not block, and is still recorded', () => {
  const d = check('native: a development-scope high added, blocking');
  assert.equal(d.findings[0].scope, 'development');
  assert.match(summary(d), /harbor-lane-test-runner/);
});

test('a vulnerable dependency the change removes is not its finding', () => {
  check('native: a removed critical, blocking');
});

test('an accepted advisory passes, naming its record', () => {
  const d = check('native: an accepted advisory, blocking');
  assert.match(summary(d), /records\/risk-acceptance\/2026-10-harbor-lane-parser\.md/);
});

test('an accepted entry with no risk-acceptance record accepts nothing', () => {
  const d = check('native: an accepted advisory naming no record, blocking');
  assert.ok(d.notes.some((n) => /names no risk-acceptance record/.test(n)), JSON.stringify(d.notes));
});

test('on a native repository no open-source job is required', () => {
  const d = check('native: no dependency changes and no open-source output, blocking');
  assert.deepEqual(d.required, ['dependency-review', 'person-tokens']);
  assert.deepEqual(requiredOutputs(true), ['dependency-review', 'person-tokens']);
  for (const name of OPEN_SOURCE_OUTPUTS) assert.ok(!d.required.includes(name), name);
  assert.equal(d.branch, 'native');
});

test('a dependency review that refused and wrote nothing blocks', () => {
  check('native: the dependency review refused and wrote nothing, blocking');
});

test('a missing dependency review output blocks', () => {
  check('native: the dependency review output missing, blocking');
});

// ---------- the open-source scanners ----------

test('elsewhere, clean scanners pass, and all six outputs are required', () => {
  const d = check('open source: everything clean, blocking');
  assert.deepEqual(d.required, ['osv-head', 'osv-base', 'osv-removed', 'gitleaks', 'semgrep', 'person-tokens']);
  assert.equal(d.branch, 'open source');
});

test('elsewhere, a gitleaks finding on the change blocks, and its secret is never shown', () => {
  const d = check('open source: a gitleaks finding on the change, blocking');
  assert.equal(d.findings[0].severity, 'critical');
  const text = summary(d);
  assert.match(text, /generic-api-key/);
  assert.ok(!text.includes('harborLaneToken = REDACTED'), 'the summary shows the matched line');
});

test('gitleaks saying it found leaks but listing none blocks', () => {
  check('open source: gitleaks says leaks but lists none, blocking');
});

test('a dependency advisory the change adds blocks', () => {
  check('open source: a dependency advisory the change adds, blocking');
});

test('a dependency advisory already on the base is recorded and does not block', () => {
  const d = check('open source: a dependency advisory already on the base, blocking');
  assert.equal(d.findings[0].isNew, false);
  assert.match(summary(d), /on the base already/);
});

test('an advisory accepted under its alias passes', () => {
  check('open source: a dependency advisory accepted by its alias, blocking');
});

test('with no score the severity word is read, and a critical blocks', () => {
  check('open source: a critical by severity word alone, blocking');
});

test('a development-only dependency advisory does not block', () => {
  check('open source: a development-only dependency advisory, blocking');
});

test('a repository with no dependency files passes the dependency job with the note', () => {
  check('open source: no dependency files, blocking');
});

// ---------- a change that hides its dependencies ----------

function removesEveryDependencyFile(name) {
  const { input } = inputOf(name);
  const d = decide(input);
  const f = d.findings.find((x) => x.id === DEPENDENCY_FILES_REMOVED);
  assert.ok(f,
    `${UNACCEPTABLE}: "${name}" has no ${DEPENDENCY_FILES_REMOVED} finding: ${JSON.stringify({ result: d.result, errors: d.errors, notes: d.notes })}`);
  assert.equal(f.severity, 'high');
  assert.equal(f.isNew, true);
  assert.ok(!d.notes.some((n) => /no dependency files/.test(n)), `${HIDDEN}: "${name}" says no dependency files`);
  assert.match(summary(d), new RegExp(EVERY_DEPENDENCY_FILE_REMOVED));
  return { d, f };
}

test('a change that deletes its only lockfile blocks, though the change scan finds no dependency files', () => {
  removesEveryDependencyFile('open source: the change deletes its only lockfile, blocking');
  check('open source: the change deletes its only lockfile, blocking');
  removesEveryDependencyFile('open source: the change deletes its only lockfile, base vulnerable, blocking');
  check('open source: the change deletes its only lockfile, base vulnerable, blocking');
  const { f } = removesEveryDependencyFile('open source: the change deletes its only lockfile, advisory');
  assert.equal(f.blocks, true, `${HIDDEN}: the advisory run does not count it`);
  check('open source: the change deletes its only lockfile, advisory');
});

test('a change retiring its last dependency file is accepted through risk records, like any other finding', () => {
  const { s, input } = inputOf('open source: the last dependency file retired with its records, blocking');
  const r = decide(input);
  assert.equal(r.result, s.expect.result, `${UNACCEPTABLE}: ${JSON.stringify({ result: r.result, errors: r.errors })}`);
  const d = check('open source: the last dependency file retired with its records, blocking');
  const { f } = removesEveryDependencyFile('open source: the last dependency file retired with its records, blocking');
  assert.equal(f.accepted, 'records/risk-acceptance/2026-11-okafor-ledger-retired.md');
  assert.equal(d.errors.length, 0, `${UNACCEPTABLE}: it is still an error no record can clear`);
  // Accepting the whole retirement does not accept the lockfile it removes: each needs its record.
  check('open source: the last dependency file retired, its lockfile not accepted, blocking');
});

test('no dependency files at the change passes only when the base scan says so too', () => {
  check('open source: no dependency files at the change and its base scan missing, blocking');
});

test('a lockfile the change deletes or renames among several is one would-block item each', () => {
  const d = check('open source: the change deletes lockfiles among several, blocking');
  for (const f of d.findings) {
    assert.equal(f.blocks, true, `${HIDDEN}: ${f.id}`);
    assert.equal(f.severity, 'high');
  }
  assert.match(summary(d), /services\/okafor-ledger\/Cargo\.lock/);
  check('open source: the change deletes lockfiles among several, advisory');
  check('open source: the change deletes files that are not lockfiles, blocking');
  check('open source: the removed-lockfile list could not be read, blocking');
});

test('a lockfile retired on purpose is accepted only through the accepted list', () => {
  check('open source: a removed lockfile accepted with its record, blocking');
});

// Separators in one summary table row: pipes not escaped by an odd run of backslashes.
function cellSeparators(row) {
  let n = 0;
  for (let i = 0; i < row.length; i++) {
    if (row[i] !== '|') continue;
    let k = 0;
    while (i - 1 - k >= 0 && row[i - 1 - k] === '\\') k++;
    if (k % 2 === 0) n++;
  }
  return n;
}

test('a value ending in a backslash, or carrying one before a pipe, cannot break the summary table', () => {
  const finding = {
    scanner: 'semgrep', severity: 'high', scope: 'runtime', isNew: true, accepted: null, blocks: true, note: null,
    id: 'harbor-lane.rule:src\\okafor\\', where: 'src\\|okafor.js:3', words: 'Mira Okafor wrote C:\\temp\\',
  };
  const d = { mode: 'blocking', branch: 'open source', native: false, notes: [], errors: [], findings: [finding], annotation: 'security-scan blocks: 1' };
  const rows = summary(d).split('\n').filter((l) => l.startsWith('| '));
  const header = cellSeparators(rows[0]);
  for (const row of rows) assert.equal(cellSeparators(row), header, `a value broke the summary table: ${row}`);
  assert.equal(cell('ends\\'), 'ends\\\\');
  assert.equal(cell('a\\|b'), 'a\\\\\\|b');
});

test('lockfile names are read by the file name alone', () => {
  for (const f of ['package-lock.json', 'a/b/yarn.lock', 'pnpm-lock.yaml', 'svc/Cargo.lock', 'go.mod',
    'poetry.lock', 'requirements.txt', 'requirements-prod.txt', 'Gemfile.lock', 'composer.lock']) {
    assert.ok(isLockfile(f), `${HIDDEN}: ${f} is not read as a lockfile`);
  }
  for (const f of ['package.json', 'src/lock.js', 'yarn.lock.bak', 'docs/requirements.md']) {
    assert.ok(!isLockfile(f), `${f} is read as a lockfile`);
  }
  assert.match(readRemovedLockfiles(undefined).error, /wrote no output/);
});

test('an ERROR-level Semgrep result blocks', () => {
  const d = check('open source: an ERROR-level Semgrep result, blocking');
  assert.equal(d.findings[0].severity, 'high');
});

test('a WARNING-level Semgrep result is recorded and does not block', () => {
  const d = check('open source: a WARNING-level Semgrep result, blocking');
  assert.equal(d.findings[0].severity, 'medium');
  assert.ok(d.notes.some((n) => /semgrep reported 1/.test(n)), JSON.stringify(d.notes));
});

// ---------- output that cannot be read ----------

test('malformed scanner output blocks in blocking mode', () => {
  check('open source: malformed osv-scanner output, blocking');
});

test('malformed scanner output is counted, and passes, in advisory mode', () => {
  check('open source: malformed osv-scanner output, advisory');
});

test('a scanner that crashed blocks', () => {
  check('open source: osv-scanner crashed, blocking');
  check('open source: Semgrep crashed, blocking');
});

test('a scanner job that did not run blocks', () => {
  check('open source: the gitleaks job did not run, blocking');
});

test('a malformed accepted list blocks', () => {
  check('open source: a malformed accepted list, blocking');
});

// ---------- the mode ----------

test('an unset mode reads as blocking and says so', () => {
  const d = check('unset mode: a runtime high added');
  assert.equal(annotations(d)[0], '::warning title=security-scan::SECURITY_SCAN_MODE is unset; read as blocking');
});

test('an unknown mode reads as blocking and says so', () => {
  check('unknown mode: a runtime high added');
});

test('the switches read as written', () => {
  assert.deepEqual(readMode('advisory'), { mode: 'advisory', note: null });
  assert.deepEqual(readMode(' Blocking '), { mode: 'blocking', note: null });
  assert.equal(readMode('').mode, 'blocking');
  assert.equal(readNative('true').native, true);
  assert.equal(readNative('TRUE').native, true);
  assert.equal(readNative(undefined).native, false);
  assert.equal(readNative('false').native, false);
  const odd = readNative('yes');
  assert.equal(odd.native, false);
  assert.match(odd.note, /open-source scanners run/);
});

test('severity is one scale for every scanner', () => {
  assert.equal(fromCvss('9.0'), 'critical');
  assert.equal(fromCvss('8.9'), 'high');
  assert.equal(fromCvss('7.0'), 'high');
  assert.equal(fromCvss('6.9'), 'medium');
  assert.equal(fromCvss('3.9'), 'low');
  assert.equal(fromCvss(''), null);
  assert.equal(fromWord('MODERATE'), 'medium');
  assert.equal(fromWord('ERROR'), 'high');
  assert.equal(fromWord('WARNING'), 'medium');
  assert.equal(fromWord('INFO'), 'low');
  assert.equal(fromWord('odd'), null);
});

test('the dependency review is handed only accepted advisories that name a record', () => {
  const accepted = readAccepted(JSON.stringify(liveList([
    ...fixture.accepted['parser-advisory'],
    ...fixture.accepted['parser-advisory-no-record'].map((e) => ({ ...e, id: 'GHSA-c3pq-7v5r-hj8x' })),
    ...fixture.accepted['utils-advisory-by-alias'],
  ])), TODAY);
  assert.equal(allowGhsas(accepted), 'GHSA-2m4c-9fq8-wx7h');
  assert.equal(allowGhsas(readAccepted(null, TODAY)), '');
});

// ---------- the end of an acceptance: the release image scan's rule ----------
// .github/actions/docker-build-push/action.yml: an entry's `expires` is the last day (UTC)
// it holds; an entry with no real YYYY-MM-DD day there makes the list unreadable; from the day
// after, the entry accepts nothing.

// Said only when a check goes red on an acceptance read past its end or without one.
const EXPIRED = 'an expired acceptance still lets its finding through';
const PARSER = { id: 'GHSA-2m4c-9fq8-wx7h', record: 'records/risk-acceptance/2026-10-harbor-lane-parser.md' };

function decideAccepted(list, today) {
  const { input } = inputOf('native: an accepted advisory, blocking');
  return decide({ ...input, accepted: JSON.stringify(list), today });
}

test('an accepted entry with no real end day makes the accepted list unreadable', () => {
  for (const entry of [
    { ...PARSER },
    { ...PARSER, expires: '' },
    { ...PARSER, expires: 20270217 },
    { ...PARSER, expires: '2027-2-17' },
    { ...PARSER, expires: '2027-02-30' },
    { ...PARSER, expires: '2027-02-17T00:00:00Z' },
  ]) {
    const why = JSON.stringify(entry);
    const accepted = readAccepted(JSON.stringify([entry]), '2027-02-01');
    assert.ok(accepted.error, `${EXPIRED}: ${why} was read as a list`);
    assert.match(accepted.error, /expires/, `${EXPIRED}: ${why}: ${accepted.error}`);
    assert.deepEqual(accepted.entries, [], `${EXPIRED}: ${why}`);
    assert.equal(allowGhsas(accepted), '', `${EXPIRED}: ${why}`);
    const d = decideAccepted([entry], '2027-02-01');
    assert.equal(d.result, 'fail', `${EXPIRED}: ${why}: ${JSON.stringify({ result: d.result, errors: d.errors })}`);
    assert.ok(d.errors.some((e) => /expires/.test(e)), `${EXPIRED}: ${why}: ${JSON.stringify(d.errors)}`);
  }
});

test('an accepted entry still holds on its end day', () => {
  const list = [{ ...PARSER, expires: '2027-02-17' }];
  const accepted = readAccepted(JSON.stringify(list), '2027-02-17');
  assert.equal(accepted.error, null, `${EXPIRED}: ${accepted.error}`);
  assert.deepEqual(accepted.entries.map((e) => e.id), [PARSER.id], `${EXPIRED}: the entry was dropped on its own end day`);
  assert.equal(allowGhsas(accepted, '2027-02-17'), PARSER.id, `${EXPIRED}: the entry was not handed on on its own end day`);
  const d = decideAccepted(list, '2027-02-17');
  assert.equal(d.result, 'pass', `${EXPIRED}: the entry no longer accepted its finding on its own end day: ${JSON.stringify(d.errors)}`);
  assert.equal(d.findings[0].accepted, PARSER.record, EXPIRED);
});

test('an accepted entry accepts nothing from the day after its end', () => {
  const list = [{ ...PARSER, expires: '2027-02-17' }];
  const accepted = readAccepted(JSON.stringify(list), '2027-02-18');
  assert.equal(accepted.error, null, accepted.error);
  assert.deepEqual(accepted.entries, [], `${EXPIRED}: the entry was kept the day after its end`);
  assert.ok(accepted.notes.some((n) => n.includes(PARSER.id) && /expired/.test(n)), `${EXPIRED}: ${JSON.stringify(accepted.notes)}`);
  assert.equal(allowGhsas(accepted, '2027-02-18'), '', `${EXPIRED}: the dependency review was handed ${allowGhsas(accepted, '2027-02-18')}`);
  assert.equal(allowGhsas({ entries: [{ ...PARSER, expires: '2027-02-17' }] }, '2027-02-18'), '',
    `${EXPIRED}: an entry read on its end day was handed on the day after`);
  const d = decideAccepted(list, '2027-02-18');
  assert.equal(d.result, 'fail', `${EXPIRED}: ${JSON.stringify(d.findings.map((f) => ({ id: f.id, accepted: f.accepted })))}`);
  assert.equal(d.findings[0].accepted, null, EXPIRED);
  assert.equal(d.findings[0].blocks, true, EXPIRED);
});

test('an accepted entry is held to today\'s day (UTC) when no day is given', () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  assert.equal(allowGhsas(readAccepted(JSON.stringify([{ ...PARSER, expires: today }]))), PARSER.id, EXPIRED);
  assert.equal(allowGhsas(readAccepted(JSON.stringify([{ ...PARSER, expires: yesterday }]))), '', EXPIRED);
});

// ---------- unknown scope, Semgrep acceptance, advisory failures ----------

test('a dependency of unknown scope blocks like runtime', () => {
  const d = check('native: an unknown-scope high added, blocking');
  assert.equal(d.findings[0].scope, 'unknown');
  check('native: an unknown-scope high added, advisory');
  assert.equal(blocks({ isNew: true, severity: 'high', scope: 'unknown', accepted: null }), true, MISSED);
  assert.equal(blocks({ isNew: true, severity: 'critical', scope: 'runtime', accepted: null }), true, MISSED);
  assert.equal(blocks({ isNew: true, severity: 'critical', scope: 'development', accepted: null }), false, WRONGLY_BLOCKED);
});

test('a Semgrep entry naming only a rule id accepts nothing, and the summary says so', () => {
  const d = check('open source: a Semgrep result accepted by its bare rule id, blocking');
  assert.deepEqual(d.findings[0].ids, ['javascript.lang.security.audit.eval-detected:src/run.js']);
  assert.match(summary(d), /names a Semgrep rule without a path/);
  check('open source: a Semgrep result accepted by rule and path, blocking');
});

test('in advisory mode a scanner job that failed counts as one would-block item and passes', () => {
  check('native: the dependency review refused, advisory');
  check('open source: the osv-scanner job failed, advisory');
  const d = check('open source: every scanner job failed, advisory');
  assert.match(summary(d), /each counts as one would-block item/);
  assert.equal(annotations(d).at(-1), '::warning title=security-scan::security-scan would block: 3');
});

// ---------- the person-token check, on every branch ----------

const PERSON_TOKEN_ID = 'person-token:.github/workflows/release.yml:HARBOR_LANE_PAT';

test('a person token the change adds blocks in blocking mode, and points at its line', () => {
  const d = check('native: a person token the change adds, blocking');
  const lines = annotations(d);
  assert.equal(lines.at(-1), '::error title=security-scan::security-scan blocks: 1');
  const at = lines.find((l) => l.includes('file=.github/workflows/release.yml'));
  assert.ok(at, `${MISSED}: no annotation points at the workflow: ${JSON.stringify(lines)}`);
  assert.match(at, /^::error file=\.github\/workflows\/release\.yml,line=14,title=security-scan::\.github\/workflows\/release\.yml line 14 uses the repository secret HARBOR_LANE_PAT/);
  const text = summary(d);
  assert.ok(text.includes(PERSON_TOKEN_ID), text);
  assert.match(text, /github\.token/, 'the summary does not say what to use instead');
  assert.match(text, /actions\/create-github-app-token/, 'the summary does not say what to use instead');
  const said = text.split('\n').find((l) => l.startsWith('- .github/workflows/release.yml line 14'));
  assert.ok(said && said.endsWith('(${{ steps.<id>.outputs.token }}).'), `${MISSED}: the summary cuts the refusal short: ${said}`);
});

test('a person token the change adds is counted, and passes, in advisory mode', () => {
  const d = check('open source: a person token the change adds, advisory');
  assert.ok(annotations(d).some((l) => /^::warning file=\.github\/workflows\/release\.yml,line=14,/.test(l)),
    `${MISSED}: the advisory run does not point at the line`);
});

test('a person token its exception allows is recorded and does not block', () => {
  const d = check('native: a person token its exception allows, blocking');
  assert.equal(d.findings[0].id, PERSON_TOKEN_ID);
  assert.ok(d.notes.includes('person tokens: read the 1 workflow file(s) the change touches'), JSON.stringify(d.notes));
  assert.ok(!annotations(d).some((l) => l.includes('file=')), `${WRONGLY_BLOCKED}: an allowed use is annotated as refused`);
});

test('the accepted list never accepts a person token: only the exceptions file does, with its end date', () => {
  const d = check('native: a person token named in the accepted list, blocking');
  assert.equal(d.findings[0].accepted, null, `${MISSED}: the accepted list let a person token in`);
});

test('a person-token check that did not run, crashed or wrote what cannot be read blocks', () => {
  check('native: the person-token check did not run, blocking');
  check('open source: the person-token check crashed, blocking');
  check('native: the person-token output is not JSON, blocking');
  const d = check('native: the exceptions file the change writes cannot be read, blocking');
  assert.ok(d.errors.some((e) => /person-token-exceptions\.json/.test(e)), JSON.stringify(d.errors));
});

test('an annotation\'s file name cannot break out of its property', () => {
  assert.equal(escapeProperty('a,b:c%d\ne'), 'a%2Cb%3Ac%25d%0Ae');
});

// ---------- the workflow, as GitHub runs it ----------

const WORKFLOW = path.join(here, '..', '.github', 'workflows', 'security-scan.yml');
const workflowLines = fs.readFileSync(WORKFLOW, 'utf8').split('\n');
const SCANNER_JOBS = ['dependency-review', 'osv-scanner', 'gitleaks', 'semgrep', 'person-tokens'];
const OPEN_SOURCE_JOBS = ['osv-scanner', 'gitleaks', 'semgrep'];
const QUIETING_FILES = ['.semgrepignore', '.gitleaksignore', '.gitleaks.toml', 'osv-scanner.toml'];
const STRIP_STEP = 'Remove the files a change could quiet the scan with';
// Said only when a check goes red on a change that quieted the scan from inside itself.
const QUIETED = 'a change quieted the scan from inside itself';
// Said only when a check goes red on an advisory run a scanner job could turn red.
const ADVISORY_RED = 'in advisory mode a scanner job can still turn the workflow red';

function jobLines(name) {
  const start = workflowLines.indexOf(`  ${name}:`);
  assert.ok(start >= 0, `the workflow has no job "${name}"`);
  let end = start + 1;
  while (end < workflowLines.length && !/^ {0,2}\S/.test(workflowLines[end])) end++;
  return workflowLines.slice(start, end);
}

function jobKey(name, key) {
  const line = jobLines(name).find((l) => l.startsWith(`    ${key}:`));
  return line === undefined ? undefined : line.slice(`    ${key}:`.length).trim();
}

function runOf(lines) {
  const i = lines.findIndex((l) => /^ {8}run: \|\s*$/.test(l));
  if (i < 0) {
    const one = lines.find((l) => /^ {8}run: /.test(l));
    return one === undefined ? null : one.replace(/^ {8}run: /, '');
  }
  const body = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() === '') { body.push(''); continue; }
    if (!l.startsWith(' '.repeat(10))) break;
    body.push(l.slice(10));
  }
  return body.join('\n');
}

function steps(name) {
  const out = [];
  let cur = null;
  for (const line of jobLines(name)) {
    const m = line.match(/^ {6}- name: (.*)$/);
    if (m) { cur = { name: m[1].trim(), lines: [] }; out.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  return out.map((s) => ({ name: s.name, text: s.lines.join('\n'), run: runOf(s.lines) }));
}

function scanStepIndex(list) {
  return list.findIndex((s) => s.run && /"\$RUNNER_TEMP\/osv-scanner" scan|"\$RUNNER_TEMP\/gitleaks" git|semgrep scan/.test(s.run));
}

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'security-scan-workflow-'));
  const runner = path.join(dir, 'runner-temp');
  fs.mkdirSync(runner);
  const gitConfig = path.join(dir, 'gitconfig');
  fs.writeFileSync(gitConfig, '');
  const env = {
    PATH: process.env.PATH, HOME: dir, RUNNER_TEMP: runner,
    GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1',
  };
  return { dir, runner, env };
}

function bash(script, box, extraEnv = {}) {
  const r = spawnSync('bash', ['-c', script], { cwd: box.dir, env: { ...box.env, ...extraEnv }, encoding: 'utf8' });
  assert.equal(r.status, 0, `the step ended with exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r;
}

function git(box, ...args) {
  const r = spawnSync('git', ['-C', path.join(box.dir, 'target'), '-c', 'user.name=Mira Okafor',
    '-c', 'user.email=mira@harbor-lane.example', '-c', 'commit.gpgsign=false', ...args],
  { env: box.env, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function write(root, rel, text = 'x\n') {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function filesUnder(root) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && e.name === '.git') continue;
      if (e.isDirectory()) walk(p); else out.push(path.relative(root, p));
    }
  };
  walk(root);
  return out.sort();
}

// A change that brings its own ignore files at the root and deeper down, one as a link.
function changeWithIgnoreFiles(box) {
  const target = path.join(box.dir, 'target');
  write(target, 'src/app.js', 'run(input)\n');
  write(target, 'keep.txt', 'kept\n');
  for (const f of QUIETING_FILES) write(target, f, '*\n');
  write(target, 'services/harbor-lane/osv-scanner.toml', '[[IgnoredVulns]]\nid = "GHSA-c3pq-7v5r-hj8x"\n');
  write(target, 'services/harbor-lane/.semgrepignore', 'src/\n');
  fs.symlinkSync('../keep.txt', path.join(target, 'services', '.gitleaksignore'));
  return target;
}

test('every open-source scanner job removes the change\'s own ignore files before it scans', () => {
  let reference = null;
  for (const job of OPEN_SOURCE_JOBS) {
    const list = steps(job);
    const strip = list.findIndex((s) => s.name === STRIP_STEP);
    assert.ok(strip >= 0, `${QUIETED}: the job ${job} has no step "${STRIP_STEP}"`);
    const scan = scanStepIndex(list);
    assert.ok(scan >= 0, `the job ${job} has no scan step`);
    assert.ok(strip < scan, `${QUIETED}: the job ${job} scans before it removes the ignore files`);
    if (reference === null) reference = list[strip].run;
    assert.equal(list[strip].run, reference, `the job ${job} removes different files from the others`);

    const box = sandbox();
    try {
      const target = changeWithIgnoreFiles(box);
      write(target, '.git/.gitleaksignore', 'kept inside .git\n');
      const r = bash(list[strip].run, box);
      const left = filesUnder(target).filter((f) => QUIETING_FILES.includes(path.basename(f)));
      assert.deepEqual(left, [], `${QUIETED}: the job ${job} left ${left.join(', ')} in the checkout`);
      assert.deepEqual(filesUnder(target), ['keep.txt', 'src/app.js'], `the job ${job} removed more than the ignore files`);
      assert.ok(fs.existsSync(path.join(target, '.git', '.gitleaksignore')), `the job ${job} reached into .git`);
      assert.match(r.stdout, /Removed before scanning/);
      assert.ok(r.stdout.split('\n').every((l) => !l.startsWith('::')), 'a removed file name became a workflow command');
    } finally {
      fs.rmSync(box.dir, { recursive: true, force: true });
    }
  }
});

test('in the Semgrep job the removal is committed, so the baseline scan reads a clean tree and the change', () => {
  const list = steps('semgrep');
  const strip = list.find((s) => s.name === STRIP_STEP);
  assert.ok(strip, `${QUIETED}: the Semgrep job has no step "${STRIP_STEP}"`);
  const scan = scanStepIndex(list);
  const commit = list.findIndex((s) => s.run && /commit/.test(s.run) && /status --porcelain/.test(s.run));
  assert.ok(commit >= 0 && commit < scan, 'the Semgrep job does not commit the removal before it scans');
  const box = sandbox();
  try {
    const target = path.join(box.dir, 'target');
    write(target, 'src/app.js', 'run(input)\n');
    write(target, '.semgrepignore', 'vendor/\n');
    git(box, 'init', '--quiet');
    git(box, 'add', '--all');
    git(box, 'commit', '--quiet', '--message', 'base');
    const base = git(box, 'rev-parse', 'HEAD');
    changeWithIgnoreFiles(box);
    write(target, 'src/new.js', 'eval(input)\n');
    git(box, 'add', '--all');
    git(box, 'commit', '--quiet', '--message', 'the change');
    const change = git(box, 'rev-parse', 'HEAD');
    bash(strip.run, box);
    bash(list[commit].run, box);
    assert.equal(git(box, 'status', '--porcelain', '--untracked-files=no'), '', 'the tree Semgrep reads is not clean');
    const tracked = git(box, 'ls-files').split('\n');
    const left = tracked.filter((f) => QUIETING_FILES.includes(path.basename(f)));
    assert.deepEqual(left, [], `${QUIETED}: the commit Semgrep scans still holds ${left.join(', ')}`);
    assert.equal(git(box, 'rev-parse', 'HEAD~1'), change, 'the removal is not committed on top of the change');
    const changed = git(box, 'diff', '--name-only', base, 'HEAD').split('\n');
    assert.ok(changed.includes('src/new.js'), 'the code the change adds is no longer between the base and the scanned commit');
    // Run again on a clean tree: nothing to commit, and the step still succeeds.
    bash(list[commit].run, box);
    assert.equal(git(box, 'rev-parse', 'HEAD~1'), change, 'a clean tree gained a second commit');
  } finally {
    fs.rmSync(box.dir, { recursive: true, force: true });
  }
});

test('osv-scanner reads an empty config the workflow writes and scans ignored lockfiles, at the change and at its base', () => {
  const list = steps('osv-scanner');
  const scan = list[scanStepIndex(list)];
  assert.ok(scan, 'the osv-scanner job has no scan step');
  const box = sandbox();
  try {
    const target = path.join(box.dir, 'target');
    write(target, 'package-lock.json', '{}\n');
    write(target, 'services/harbor-lane/yarn.lock', '# yarn\n');
    write(target, 'services/okafor-ledger/Cargo.lock', '# cargo\n');
    write(target, 'docs/okafor-notes.md', 'notes\n');
    git(box, 'init', '--quiet');
    git(box, 'add', '--all');
    git(box, 'commit', '--quiet', '--message', 'base');
    const base = git(box, 'rev-parse', 'HEAD');
    write(target, 'osv-scanner.toml', '[[IgnoredVulns]]\nid = "GHSA-c3pq-7v5r-hj8x"\n');
    write(target, '.gitignore', 'package-lock.json\n');
    git(box, 'rm', '--quiet', 'services/harbor-lane/yarn.lock', 'docs/okafor-notes.md');
    git(box, 'mv', 'services/okafor-ledger/Cargo.lock', 'services/okafor-ledger/Cargo.lock.old');
    fs.mkdirSync(path.join(target, 'apps', 'lanternfold'), { recursive: true });
    git(box, 'mv', 'package-lock.json', 'apps/lanternfold/package-lock.json');
    git(box, 'add', '--all');
    git(box, 'commit', '--quiet', '--message', 'the change');
    const fake = path.join(box.runner, 'osv-scanner');
    fs.writeFileSync(fake, [
      '#!/bin/sh',
      'cfg=""; prev=""',
      'for a in "$@"; do if [ "$prev" = "--config" ]; then cfg="$a"; fi; prev="$a"; done',
      'size=missing',
      'if [ -n "$cfg" ] && [ -f "$cfg" ]; then size=$(wc -c < "$cfg" | tr -d " "); fi',
      'printf "%s|config=%s|bytes=%s\\n" "$*" "$cfg" "$size" >> "$RUNNER_TEMP/osv-calls"',
      'echo \'{"results":[]}\'',
      '',
    ].join('\n'));
    fs.chmodSync(fake, 0o755);
    bash(scan.run, box, { BASE_SHA: base });
    const calls = fs.readFileSync(path.join(box.runner, 'osv-calls'), 'utf8').trim().split('\n');
    assert.equal(calls.length, 2, `osv-scanner ran ${calls.length} time(s), not at the change and at its base`);
    for (const call of calls) {
      const [argv, cfg, bytes] = call.split('|');
      assert.match(` ${argv} `, / --no-ignore /, `${QUIETED}: osv-scanner skips a lockfile .gitignore lists: ${argv}`);
      assert.equal(bytes, 'bytes=0', `${QUIETED}: osv-scanner reads a config that is not the workflow's empty one: ${call}`);
      const file = cfg.slice('config='.length);
      assert.ok(file.startsWith(box.runner) && !file.startsWith(path.join(box.runner, 'base')),
        `${QUIETED}: osv-scanner's config comes from a checkout: ${file}`);
    }
    assert.equal(fs.readFileSync(path.join(box.dir, 'scan', 'osv-head.exit'), 'utf8').trim(), '0');
    assert.equal(fs.readFileSync(path.join(box.dir, 'scan', 'osv-base.exit'), 'utf8').trim(), '0');
    const removed = {
      exit: fs.readFileSync(path.join(box.dir, 'scan', 'osv-removed.exit'), 'utf8').trim(),
      text: fs.readFileSync(path.join(box.dir, 'scan', 'osv-removed.out'), 'utf8'),
    };
    const ids = (readRemovedLockfiles(removed).findings || []).map((f) => f.id).sort();
    assert.deepEqual(ids, ['lockfile-removed:services/harbor-lane/yarn.lock', 'lockfile-removed:services/okafor-ledger/Cargo.lock'],
      `${HIDDEN}: the lockfiles the change deleted and renamed are not all listed, or a lockfile moved under its own name was: ${JSON.stringify(removed)}`);
  } finally {
    fs.rmSync(box.dir, { recursive: true, force: true });
  }
});

test('a lockfile moved to a new folder under its own name is not removed; a deletion, or a rename to another name, still is', () => {
  const out = (parts) => ({ exit: '0', text: parts.map((p) => `${p}\0`).join('') });
  const ids = (o) => (readRemovedLockfiles(o).findings || []).map((f) => f.id).sort();
  assert.deepEqual(ids(out(['R100', 'plugins/old-name/bridge/package-lock.json', 'plugins/new-name/bridge/package-lock.json'])), [],
    `${HIDDEN}: a lockfile moved under its own name, still scanned at its new path, blocks as removed`);
  assert.deepEqual(ids(out(['R100', 'app/yarn.lock', 'app/yarn.lock.bak', 'D', 'svc/Cargo.lock', 'R087', 'web/package-lock.json', 'web/package-lock.json.txt'])),
    ['lockfile-removed:app/yarn.lock', 'lockfile-removed:svc/Cargo.lock', 'lockfile-removed:web/package-lock.json']);
  assert.deepEqual(ids(out(['R095', 'a/package-lock.json', 'b/yarn.lock'])), ['lockfile-removed:a/package-lock.json'],
    'a lockfile renamed to another kind of lockfile is not the same file moved');
  assert.match(readRemovedLockfiles({ exit: '0', text: 'R100\0only-one-path\0' }).error || '', /could not be read/);
});

test('Semgrep scans files the change lists in .gitignore', () => {
  const list = steps('semgrep');
  const scan = list[scanStepIndex(list)];
  assert.ok(scan, 'the Semgrep job has no scan step');
  assert.match(scan.run.replace(/\\\n\s*/g, ' '), /semgrep scan [^\n]*--no-git-ignore(\s|$)/,
    `${QUIETED}: Semgrep skips a file the change lists in .gitignore`);
});

test('the README names Semgrep\'s built-in default ignore list among the known limits', () => {
  const readme = fs.readFileSync(path.join(here, '..', 'security-scan', 'README.md'), 'utf8');
  const limits = readme.split(/^## /m).find((s) => s.startsWith('Known limits'));
  assert.ok(limits, 'the README has no Known limits section');
  assert.match(limits, /default ignore list/i, 'Known limits does not name Semgrep\'s built-in default ignore list');
  for (const dir of ['test/', 'vendor/', 'node_modules/']) assert.ok(limits.includes(dir), `Known limits does not name ${dir}`);
});

test('the dependency review fails on runtime and unknown scopes, never development', () => {
  const line = jobLines('dependency-review').find((l) => /^\s+fail-on-scopes:/.test(l));
  assert.ok(line, 'the dependency review names no fail-on-scopes');
  const scopes = line.split(':')[1].split(',').map((x) => x.trim());
  assert.ok(scopes.includes('runtime'), `${MISSED}: fail-on-scopes leaves out runtime`);
  assert.ok(scopes.includes('unknown'), `${MISSED}: fail-on-scopes leaves out unknown`);
  assert.ok(!scopes.includes('development'), `${WRONGLY_BLOCKED}: fail-on-scopes includes development`);
});

test('in advisory mode only the security-scan job decides the workflow\'s result', () => {
  // Keyed on the variable, never on the first job's output: a first job that failed leaves
  // that output empty, and the scanners would run strict.
  for (const job of SCANNER_JOBS) {
    assert.equal(jobKey(job, 'continue-on-error'), "${{ vars.SECURITY_SCAN_MODE == 'advisory' }}",
      `${ADVISORY_RED}: the job ${job}`);
  }
  assert.equal(jobKey('plan', 'continue-on-error'), "${{ vars.SECURITY_SCAN_MODE == 'advisory' }}",
    `${ADVISORY_RED}: the job plan`);
  assert.equal(jobKey('security-scan', 'continue-on-error'), undefined,
    'the security-scan job itself is continue-on-error, so it never fails the run');
  assert.match(jobKey('security-scan', 'if'), /!cancelled\(\)/, 'the security-scan job does not run after a scanner job fails');
  for (const job of SCANNER_JOBS) {
    const upload = steps(job).find((s) => /upload-artifact/.test(s.text));
    assert.ok(upload && /if: \$\{\{ !cancelled\(\) \}\}/.test(upload.text), `the job ${job} drops its output when a step fails`);
  }
});

// ---------- which runs a newer one cancels ----------
// GitHub's expression grammar as far as concurrency here needs it: quoted text, true, false,
// null and numbers, a context read by name, ==, !=, !, && and || (each giving back an operand),
// parentheses and format(). A shape outside it throws, so the test goes red rather than guessing.
function evaluateExpression(body, ctx) {
  const toks = body.match(/'(?:[^']|'')*'|\|\||&&|==|!=|[!(),.]|[A-Za-z_][A-Za-z0-9_-]*|-?\d+|\S/g) ?? [];
  let i = 0;
  const peek = (v) => toks[i] === v;
  const take = (v) => { if (toks[i] !== v) throw new Error(`expected ${v} in ${body}`); i++; };
  const loose = (v) => (typeof v === 'string' ? v.toLowerCase() : v);
  const or = () => { let v = and(); while (peek('||')) { i++; const r = and(); v = v || r; } return v; };
  const and = () => { let v = cmp(); while (peek('&&')) { i++; const r = cmp(); v = v && r; } return v; };
  const cmp = () => {
    let v = unary();
    while (peek('==') || peek('!=')) { const op = toks[i++]; const r = unary(); v = op === '==' ? loose(v) === loose(r) : loose(v) !== loose(r); }
    return v;
  };
  const unary = () => (peek('!') ? (i++, !unary()) : primary());
  const primary = () => {
    const t = toks[i++];
    if (t === undefined) throw new Error(`${body} ends where a value should be`);
    if (t === '(') { const v = or(); take(')'); return v; }
    if (t.startsWith("'")) return t.slice(1, -1).replaceAll("''", "'");
    if (/^-?\d+$/.test(t)) return Number(t);
    if (t === 'true' || t === 'false') return t === 'true';
    if (t === 'null') return null;
    if (t === 'format' && peek('(')) {
      i++;
      const args = [or()];
      while (peek(',')) { i++; args.push(or()); }
      take(')');
      return String(args[0]).replace(/\{(\d+)\}/g, (_, n) => String(args[Number(n) + 1] ?? ''));
    }
    if (!/^[A-Za-z_]/.test(t) || !Object.hasOwn(ctx, t)) throw new Error(`${body} reads ${t}, which this test does not evaluate`);
    let v = ctx[t];
    while (peek('.')) { i++; const k = toks[i++]; v = v === null || v === undefined ? null : v[k] ?? null; }
    return v;
  };
  const v = or();
  if (i < toks.length) throw new Error(`${body} reads past its end at ${toks[i]}`);
  return v;
}
// A value as GitHub gives it: one whole ${{ }} keeps its type; text around one is joined. A body
// ends at its first }}, so a {0} inside it is read as text.
function evaluateValue(value, ctx) {
  if (typeof value !== 'string') return value;
  const whole = value.match(/^\$\{\{((?:(?!\}\}).)*)\}\}$/);
  if (whole) return evaluateExpression(whole[1], ctx);
  return value.replace(/\$\{\{((?:(?!\}\}).)*)\}\}/g, (_, b) => String(evaluateExpression(b, ctx) ?? ''));
}

const SUPERSEDED = 'a superseded pull-request scan is left running';
const CUT_SHORT = 'a scan that is no pull request\'s can be cancelled';
test('a newer push to a pull request cancels its older scan, and nothing else is ever cancelled', () => {
  const wf = parseYaml(fs.readFileSync(WORKFLOW, 'utf8'));
  const c = wf.concurrency;
  assert.ok(c && typeof c === 'object' && c.group !== undefined, `${SUPERSEDED}: the workflow's top holds no concurrency with a group, so every run of a pull request runs to its end: ${JSON.stringify(c)}`);
  const withConcurrency = Object.entries(wf.jobs ?? {}).filter(([, j]) => j && Object.hasOwn(j, 'concurrency')).map(([id]) => id);
  assert.deepEqual(withConcurrency, [], `${CUT_SHORT}: a job's own concurrency group can cancel or queue that job on any event`);
  const runs = [
    ['pull_request', 101, 7], ['pull_request', 102, 7], ['pull_request', 103, 8],
    ['merge_group', 104], ['merge_group', 105], ['push', 106], ['schedule', 107], ['workflow_dispatch', 108],
  ].map(([event, id, number]) => {
    const ctx = { github: { workflow: 'Security scan', event_name: event, run_id: String(id), event: event === 'pull_request' ? { pull_request: { number } } : event === 'merge_group' ? { merge_group: { head_sha: 'f'.repeat(40) } } : {} } };
    return { event, id, number, group: evaluateValue(c.group, ctx), cancel: evaluateValue(c['cancel-in-progress'], ctx) };
  });
  const [older, newer, other] = runs;
  assert.ok(older.group && older.group === newer.group, `${SUPERSEDED}: two runs of pull request 7 fall in the groups ${older.group} and ${newer.group}`);
  assert.ok(older.cancel === true && newer.cancel === true, `${SUPERSEDED}: cancel-in-progress reads ${JSON.stringify(newer.cancel)} on a pull request`);
  assert.notEqual(other.group, older.group, `${CUT_SHORT}: pull requests 7 and 8 share the group ${older.group}, so one cancels the other's scan`);
  for (const r of runs.slice(3)) {
    assert.equal(r.cancel, false, `${CUT_SHORT}: cancel-in-progress reads ${JSON.stringify(r.cancel)} on a ${r.event} run`);
    const sharing = runs.filter((x) => x !== r && x.group === r.group).map((x) => `${x.event} run ${x.id}`);
    assert.deepEqual(sharing, [], `${CUT_SHORT}: the ${r.event} run ${r.id} shares its group ${r.group}, so a newer run there cancels it while it waits`);
  }
});

// ---------- the command, as the workflow runs it ----------

function settle(mode, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'security-scan-test-'));
  try {
    for (const [name, key] of Object.entries(files)) {
      const o = outputOf(key);
      fs.writeFileSync(path.join(dir, `${name}.exit`), `${o.exit}\n`);
      fs.writeFileSync(path.join(dir, `${name}.out`), o.text ?? '');
    }
    const summaryFile = path.join(dir, 'summary.md');
    const env = { ...process.env, SECURITY_SCAN_MODE: mode, SECURITY_SCAN_NATIVE: 'true', GITHUB_STEP_SUMMARY: summaryFile };
    if (mode === undefined) delete env.SECURITY_SCAN_MODE;
    const r = spawnSync(process.execPath, [DECIDE, 'settle', '--outputs', dir, '--accepted', path.join(dir, 'absent.json')],
      { env, encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout, summary: fs.readFileSync(summaryFile, 'utf8') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the settle command fails the job on a critical in blocking mode and passes it in advisory', () => {
  const blocking = settle('blocking', { 'dependency-review': 'dr-runtime-critical', 'person-tokens': 'pt-clean' });
  assert.equal(blocking.status, 1, `${CRITICAL_PASSED}: ${blocking.stdout}`);
  assert.match(blocking.summary, /okafor-template/);
  const advisory = settle('advisory', { 'dependency-review': 'dr-runtime-critical', 'person-tokens': 'pt-clean' });
  assert.equal(advisory.status, 0, `${WRONGLY_BLOCKED}: ${advisory.stdout}`);
  assert.equal(advisory.stdout.trim().split('\n').at(-1), '::warning title=security-scan::security-scan would block: 1');
});
