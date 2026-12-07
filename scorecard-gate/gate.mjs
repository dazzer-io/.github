// The Scorecard gate: reads OpenSSF Scorecard's results and fails only on its four checks the
// checklist holds every repository to: Security-Policy, Token-Permissions, Pinned-Dependencies and
// Dangerous-Workflow. Any other check, whatever its score, fails nothing.
//
//   node scorecard-gate/gate.mjs --json <results.json>   (ossf/scorecard-action with results_format: json,
//                                                        or the scorecard command line's JSON)
//
// It reads Scorecard's JSON, where every check carries its score: a score under 10 fails the
// check, and a check absent, not scored, or scored -1 (inconclusive, Scorecard could not run it) is
// unread. An unread check fails the gate too, named as unread, never as a pass. Scorecard's SARIF
// is not read: it writes a result only for a check under its policy, so a check it could not run
// leaves no trace there and would read as passing.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const CHECKS = ['Security-Policy', 'Token-Permissions', 'Pinned-Dependencies', 'Dangerous-Workflow'];
const key = (name) => String(name ?? '').replace(/[^A-Za-z]/g, '').toLowerCase();

const { values: opt } = parseArgs({ options: { json: { type: 'string' } } });
if (!opt.json) {
  console.log('::error title=Scorecard gate::give --json <file>, the results Scorecard wrote as JSON');
  process.exit(2);
}

const verdicts = new Map(CHECKS.map((c) => [c, { state: 'unread', why: [] }]));
const mark = (name, state, why) => {
  const v = verdicts.get(CHECKS.find((c) => key(c) === key(name)));
  if (!v) return;
  if (state === 'fail' || v.state === 'unread') v.state = state;
  if (why) v.why.push(why);
};

let doc;
try { doc = JSON.parse(readFileSync(opt.json, 'utf8')); } catch (e) {
  console.log(`::error title=Scorecard gate::${opt.json} could not be read as JSON: ${e.message}`);
  process.exit(1);
}
for (const c of doc?.checks ?? []) {
  if (typeof c?.score !== 'number' || c.score < 0) continue;
  mark(c.name, c.score < 10 ? 'fail' : 'pass', c.score < 10 ? `score is ${c.score}: ${c.reason ?? ''}`.trim() : null);
}

let refused = 0;
for (const [name, { state, why }] of verdicts) {
  console.log(`${state.padEnd(7)} ${name}${state === 'unread' ? ': the results hold no reading of this check' : ''}${state === 'fail' ? why.map((w) => `\n          ${String(w).split('\n')[0]}`).join('') : ''}`);
  if (state !== 'pass') refused += 1;
}
if (refused) {
  console.log(`::error title=Scorecard gate::${[...verdicts].filter(([, v]) => v.state !== 'pass').map(([n, v]) => `${n} ${v.state === 'fail' ? 'fails' : 'is unread'}`).join(', ')}`);
  process.exitCode = 1;
} else console.log('scorecard gate: the four checks pass');
