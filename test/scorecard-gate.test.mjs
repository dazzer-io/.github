// The Scorecard gate (scorecard-gate/): reads Scorecard's JSON results and fails only on
// Security-Policy, Token-Permissions, Pinned-Dependencies and Dangerous-Workflow. Scorecard's SARIF
// writes a result only for a check under its policy, so a check it could not run (scored -1,
// inconclusive) leaves no trace there; the gate reads the JSON, where every check carries its
// score. These tests hand it invented results in the system's temp folder, and read this
// repository's own Scorecard workflow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GATE = join(ROOT, 'scorecard-gate', 'gate.mjs');
const FAILS = 'a Scorecard check the gate holds fails and the gate still passes';
const FOUR = ['Security-Policy', 'Token-Permissions', 'Pinned-Dependencies', 'Dangerous-Workflow'];
const OTHERS = ['Code-Review', 'Fuzzing', 'Maintained'];

// Scorecard's SARIF for the four: a rule for each and no result, as it writes both for four passing
// checks and for four it could not run.
const SARIF = { version: '2.1.0', runs: [{ tool: { driver: { name: 'Scorecard', rules: FOUR.map((name) => ({ id: `${name.replace(/-/g, '')}ID`, name })) } }, results: [] }] };
const json = (scores) => ({ checks: Object.entries(scores).map(([name, score]) => ({ name, score, reason: `an invented reason for ${name}` })) });

const gate = (body, flag = '--json') => {
  const dir = mkdtempSync(join(tmpdir(), 'scorecard-gate-'));
  try {
    const file = join(dir, 'results');
    writeFileSync(file, JSON.stringify(body));
    const r = spawnSync(process.execPath, [GATE, flag, file], { encoding: 'utf8' });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const full = Object.fromEntries([...FOUR, ...OTHERS].map((c) => [c, 10]));

test('results where the four checks pass pass, whatever the other checks score', () => {
  const r = gate(json({ ...full, 'Code-Review': 0, Fuzzing: 2, Maintained: -1 }));
  assert.equal(r.code, 0, `results with the four checks passing were refused:\n${r.out}`);
  for (const c of FOUR) assert.match(r.out, new RegExp(`^pass +${c}$`, 'm'), `${c} is not read as passing:\n${r.out}`);
  assert.doesNotMatch(r.out, /Code-Review|Fuzzing|Maintained/, `the gate judged a check it does not hold:\n${r.out}`);
});

for (const c of FOUR) {
  test(`${c} scoring under 10 is refused`, () => {
    const r = gate(json({ ...full, [c]: 9 }));
    assert.equal(r.code, 1, `${FAILS}: ${c} at 9 exited ${r.code}\n${r.out}`);
    assert.match(r.out, new RegExp(`^fail +${c}\\n +score is 9: an invented`, 'm'), `${FAILS}: ${c} does not fail with Scorecard's reason\n${r.out}`);
    assert.match(r.out, new RegExp(`Scorecard gate::.*\\b${c} fails`), `${FAILS}: the error line does not name ${c}\n${r.out}`);
  });
}

test('an inconclusive check of the four, scored -1, is refused as unread, never passed', () => {
  const r = gate(json({ ...full, 'Token-Permissions': -1 }));
  assert.equal(r.code, 1, `${FAILS}: an inconclusive Token-Permissions exited ${r.code}\n${r.out}`);
  assert.match(r.out, /^unread +Token-Permissions: /m, `${FAILS}: an inconclusive Token-Permissions is not named unread\n${r.out}`);
  assert.match(r.out, /Scorecard gate::.*\bToken-Permissions is unread/, `${FAILS}: the error line does not name the unread check\n${r.out}`);
});

test('a check of the four the results hold no score for is refused as unread, and a results file that cannot be read fails', () => {
  for (const [what, body] of [
    ['results without it', json(Object.fromEntries(FOUR.filter((c) => c !== 'Dangerous-Workflow').map((c) => [c, 10])))],
    ['results with no number for it', json({ ...full, 'Dangerous-Workflow': 'ten' })],
    ['a SARIF file', SARIF],
  ]) {
    const r = gate(body);
    assert.equal(r.code, 1, `${FAILS}: ${what} exited ${r.code}\n${r.out}`);
    assert.match(r.out, /^unread +Dangerous-Workflow: /m, `${FAILS}: ${what} does not name Dangerous-Workflow unread\n${r.out}`);
  }
  const absent = spawnSync(process.execPath, [GATE, '--json', join(tmpdir(), 'scorecard-gate-absent.json')], { encoding: 'utf8' });
  assert.equal(absent.status, 1, `${FAILS}: an absent results file exited ${absent.status}`);
  assert.notEqual(gate(SARIF, '--sarif').code, 0, `${FAILS}: the gate still reads SARIF, where an inconclusive check leaves no trace`);
});

// This repository's own Scorecard run: on every change to main and every branch protection change,
// pinned, publishing nothing; its JSON read by the gate, its SARIF uploaded to code scanning, then
// the gate with no way to pass on a failure.
test('this repository runs Scorecard on main and branch protection changes, uploads its SARIF, then gates on its JSON', () => {
  const wf = parse(readFileSync(join(ROOT, '.github/workflows/scorecard.yml'), 'utf8'));
  const NO = 'this repository runs no Scorecard gate';
  assert.deepEqual(wf.on?.push?.branches, ['main'], `${NO} on every change to main: ${JSON.stringify(wf.on)}`);
  assert.ok(wf.on && 'branch_protection_rule' in wf.on, `${NO} on branch protection changes: ${JSON.stringify(wf.on)}`);
  assert.ok(!('schedule' in wf.on), 'the weekly run is one of the organisation\'s scheduled readings, yet this workflow keeps a timed trigger');
  assert.deepEqual(wf.permissions, {}, 'the Scorecard workflow grants its token something at the top');
  const [job, ...more] = Object.values(wf.jobs ?? {});
  assert.equal(more.length, 0, 'the Scorecard workflow holds more than one job');
  assert.deepEqual(job.permissions, { contents: 'read', actions: 'read', 'security-events': 'write' }, `the Scorecard job grants more than read and security-events: write: ${JSON.stringify(job.permissions)}`);
  const steps = job.steps ?? [];
  const scorecard = (format) => steps.findIndex((s) => /^ossf\/scorecard-action@[0-9a-f]{40}$/.test(s.uses ?? '') && s.with?.results_format === format);
  const [js, sa] = [scorecard('json'), scorecard('sarif')];
  const up = steps.findIndex((s) => /^github\/codeql-action\/upload-sarif@[0-9a-f]{40}$/.test(s.uses ?? ''));
  const gateAt = steps.findIndex((s) => s.uses === './scorecard-gate');
  assert.ok(js !== -1 && sa !== -1 && up > sa && gateAt > up && gateAt > js, `${NO}: Scorecard's JSON, its SARIF, the upload and the gate are steps ${js + 1}, ${sa + 1}, ${up + 1} and ${gateAt + 1}`);
  for (const at of [js, sa]) assert.equal(steps[at].with?.publish_results, false, 'Scorecard publishes its results, so its workflow restrictions forbid the gate step');
  assert.equal(steps[gateAt].with?.json, steps[js].with?.results_file, `${NO} on the JSON Scorecard wrote`);
  assert.equal(steps[up].with?.sarif_file, steps[sa].with?.results_file, 'the upload does not send the SARIF Scorecard wrote');
  assert.ok(job['continue-on-error'] === undefined && steps[gateAt]['continue-on-error'] === undefined && steps[gateAt].if === undefined, `${NO} as a refusal: the gate step or its job carries if or continue-on-error`);
  const action = parse(readFileSync(join(ROOT, 'scorecard-gate/action.yml'), 'utf8'));
  assert.ok(action.runs?.using === 'composite' && action.runs.steps.some((s) => /gate\.mjs" --json/.test(s.run ?? '')), 'scorecard-gate/action.yml does not run gate.mjs on Scorecard\'s JSON');
});
