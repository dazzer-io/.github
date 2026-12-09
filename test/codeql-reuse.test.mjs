// codeql/reuse.mjs, the shared CodeQL scan's finder: on a push to the default branch it names the
// merge-queue run whose analysis of the very same commit, by the very same commit of the shared
// scan, main may take in place of analysing again. Main's alerts come from what it names, so
// naming a wrong run leaves main without an analysis of its own tree, and naming none only costs
// the scan machines' time.
//
// The fixture plants, under made-up names, a queued run of another commit, one by another commit
// of the shared scan, one that failed, one missing a language's results, a pull_request run of the
// same commit, and the one matching run. The script runs as the find job runs it,
// `node codeql/reuse.mjs`, against a stand-in Actions API on this machine serving each plant alone
// and then all of them together, never filtering by the query it is sent, so every condition is
// the script's own. Nothing reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REUSE = fileURLToPath(new URL('../codeql/reuse.mjs', import.meta.url));
const F = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./fixtures/codeql-reuse-runs.json', import.meta.url)), 'utf8'));
const TOKEN = 'stand-in-token';
const NOT_REUSED = 'the queued analysis was not reused for main';
const LEFT_WITHOUT = 'main was left without an analysis';

// The stand-in Actions API: this run, the caller workflow's runs (every planted run handed to it,
// whatever the query), and each run's artifacts. `answer` may replace any answer.
function standIn(listed, answer = () => null) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    seen.push({ path: url.pathname, auth: req.headers.authorization });
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const over = answer(url.pathname);
    if (over) return send(over.status, over.body);
    const root = `/repos/${F.repository}/actions`;
    if (url.pathname === `${root}/runs/${F.thisRun.id}`) return send(200, F.thisRun);
    if (url.pathname === `${root}/workflows/${F.thisRun.workflow_id}/runs`) return send(200, { total_count: listed.length, workflow_runs: listed.map((p) => p.run) });
    const m = url.pathname.match(new RegExp(`^${root}/runs/(\\d+)/artifacts$`));
    const one = m && listed.find((p) => String(p.run.id) === m[1]);
    if (one) return send(200, { total_count: one.artifacts.length, artifacts: one.artifacts });
    return send(404, { message: 'Not Found' });
  });
  return { server, seen };
}

// The script as the find job runs it: its exit status, what it said, and the run it wrote as its
// output, or null.
async function find(listed, answer) {
  const { server, seen } = standIn(listed, answer);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeql-reuse-'));
  const output = path.join(dir, 'output');
  fs.writeFileSync(output, '');
  try {
    const child = spawn(process.execPath, [REUSE], {
      env: {
        PATH: process.env.PATH, GITHUB_TOKEN: TOKEN, GITHUB_REPOSITORY: F.repository, GITHUB_RUN_ID: String(F.thisRun.id),
        GITHUB_SHA: F.sha, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_OUTPUT: output,
        LANGUAGES: JSON.stringify(F.languages), WORKFLOW_REPOSITORY: F.workflowRepository, WORKFLOW_SHA: F.workflowSha,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const status = await new Promise((ok) => child.on('close', ok));
    const written = fs.readFileSync(output, 'utf8').match(/^run=(.*)$/m)?.[1] ?? null;
    return { status, out, seen, run: written };
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const MATCH = F.runs.find((p) => p.reuse);
const PLANTS = F.runs.filter((p) => !p.reuse);

test('the fixture plants the five runs that must not be reused and the one that must', () => {
  assert.equal(PLANTS.length, 5, `Could not find the five planted runs in the fixture: ${PLANTS.length} found`);
  assert.ok(MATCH, 'Could not find the matching run in the fixture');
});

for (const p of PLANTS) {
  test(`reuse: ${p.as}, alone, is not taken`, async () => {
    const r = await find([p]);
    assert.equal(r.run, null, `${LEFT_WITHOUT}: the finder named run ${r.run} for main, ${p.as}, so the analysis was skipped; it said ${r.out}`);
    assert.equal(r.status, 0, `Could not find the finder ending cleanly with nothing to reuse: it exited ${r.status} and said ${r.out}`);
  });
}

test('reuse: the queued run of this commit by this scan, alone, is taken', async () => {
  const r = await find([MATCH]);
  assert.equal(r.run, String(MATCH.run.id), `${NOT_REUSED}: the finder named ${r.run ?? 'no run'} where run ${MATCH.run.id} analysed this commit with this scan; it exited ${r.status} and said ${r.out}`);
  assert.equal(r.status, 0, `Could not find the finder ending cleanly: it exited ${r.status} and said ${r.out}`);
  assert.match(r.out, new RegExp(`reused run ${MATCH.run.id}`), `Could not find the finder saying which run it reused: ${r.out}`);
  assert.ok(r.seen.length > 0 && r.seen.every((s) => s.auth === `Bearer ${TOKEN}`), `Could not find every request carrying the run's own token: ${JSON.stringify(r.seen)}`);
});

test('reuse: among every planted run, only the matching one is taken', async () => {
  const r = await find([...PLANTS, MATCH]);
  if (r.run !== null && r.run !== String(MATCH.run.id)) {
    const as = F.runs.find((p) => String(p.run.id) === r.run)?.as ?? 'a run nobody planted';
    assert.fail(`${LEFT_WITHOUT}: the finder named run ${r.run} for main, ${as}; it said ${r.out}`);
  }
  assert.equal(r.run, String(MATCH.run.id), `${NOT_REUSED}: the finder named no run where run ${MATCH.run.id} analysed this commit with this scan; it exited ${r.status} and said ${r.out}`);
});

// An answer it cannot read names no run, so main is analysed in full; the job stays green.
for (const [as, answer] of [
  ['the runs list answered 403', (p) => (p.endsWith('/runs') ? { status: 403, body: { message: 'Resource not accessible by integration' } } : null)],
  ['the artifacts answered 500', (p) => (p.endsWith('/artifacts') ? { status: 500, body: {} } : null)],
]) {
  test(`reuse: ${as} falls back to the full analysis`, async () => {
    const r = await find([MATCH], answer);
    assert.equal(r.run, null, `${LEFT_WITHOUT}: the finder named run ${r.run} though ${as}; it said ${r.out}`);
    assert.equal(r.status, 0, `Could not find the finder ending cleanly when ${as}: it exited ${r.status} and said ${r.out}`);
    assert.match(r.out, /GitHub answered (403|500)/, `Could not find the finder saying why it reused nothing: ${r.out}`);
  });
}
