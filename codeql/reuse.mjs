#!/usr/bin/env node
// The shared CodeQL scan's finder. On a push to the default branch, the merge queue has already
// moved the branch to exactly the commit its own run analysed, so analysing that commit again
// spends the scan machines' time for the same results. This script names the queued run whose
// analysis main may take instead, and names none unless every one of these holds for it:
//   - it is a run of the caller's own CodeQL workflow (this run's workflow_id);
//   - its event is merge_group, and its head_sha is this run's commit (GITHUB_SHA);
//   - it completed with the conclusion success;
//   - it called the shared scan at the very commit this run calls it at (its referenced_workflows
//     name this repository's .github/workflows/codeql.yml, every time at WORKFLOW_SHA), so the
//     same queries made its results;
//   - for every language the caller names, one of the three the analysis takes, exactly one
//     unexpired artifact codeql-sarif-<language> of that run and that commit.
// The first such run in the list, the newest, is written as the step's output run=<id>, and the
// upload sends its results for this commit. Anything else, an answer it cannot read included, names
// no run, so the full analysis runs as before: reusing a wrong run would leave main's alerts wrong,
// while reusing none only costs the time.
//
// It reads the run's own token (GITHUB_TOKEN, the workflow's github.token, read-only: actions: read
// and contents: read), the run's context (GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SHA,
// GITHUB_API_URL, GITHUB_OUTPUT), the caller's languages (LANGUAGES) and the shared scan's own
// repository and commit (WORKFLOW_REPOSITORY, WORKFLOW_SHA, the job's own context). run() takes a
// fetch and a writer, so nothing here names an organisation or a repository.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// This workflow's own path in its repository, as a run's referenced_workflows names it.
export const SHARED = '.github/workflows/codeql.yml';
export const LANGUAGES = new Set(['actions', 'javascript-typescript', 'python']);
const REQUEST_MS = 30000;

// Why a run cannot be reused, or null when it can be as far as the run itself says.
export function runFault(r, { sha, workflowId, workflowRepository, workflowSha }) {
  if (!Number.isSafeInteger(r?.id) || r.id <= 0) return 'it has no run id';
  if (r.workflow_id !== workflowId) return `it is a run of workflow ${r.workflow_id}, not this one`;
  if (r.event !== 'merge_group') return `its event is ${r.event}, not merge_group`;
  if (r.head_sha !== sha) return `it analysed ${r.head_sha}, not ${sha}`;
  if (r.status !== 'completed' || r.conclusion !== 'success') return `it ended ${r.status}/${r.conclusion}, not completed/success`;
  const scans = (Array.isArray(r.referenced_workflows) ? r.referenced_workflows : [])
    .filter((w) => String(w?.path ?? '').split('@')[0] === `${workflowRepository}/${SHARED}`);
  if (!scans.length) return `it called no ${workflowRepository}/${SHARED}`;
  if (scans.some((w) => w.sha !== workflowSha)) return `it called the shared scan at ${scans.map((w) => w.sha).join(', ')}, not ${workflowSha}`;
  return null;
}

// Why a run's artifacts cannot be reused, or null when each language's results are there once.
export function artifactFault(list, r, { sha, languages }) {
  const all = Array.isArray(list?.artifacts) ? list.artifacts : null;
  if (!all) return 'its artifacts are no list';
  if (list.total_count !== all.length) return `it lists ${all.length} of ${list.total_count} artifacts`;
  for (const l of languages) {
    const named = all.filter((a) => a?.name === `codeql-sarif-${l}`);
    if (named.length !== 1) return `it holds ${named.length} artifacts named codeql-sarif-${l}, not one`;
    const [a] = named;
    if (a.expired !== false || a.workflow_run?.id !== r.id || a.workflow_run?.head_sha !== sha) return `its codeql-sarif-${l} is expired or of another run or commit`;
  }
  return null;
}

// The finder. Returns its exit status; every line it says goes through `say`, and a run to reuse
// goes through `write` as run=<id>.
export async function run({ env = process.env, fetchImpl = globalThis.fetch, say = (l) => console.log(l), write = (l) => fs.appendFileSync(env.GITHUB_OUTPUT, l) } = {}) {
  const none = (why) => { say(`No queued analysis to reuse, so this commit is analysed in full: ${why}`); return 0; };
  const repo = env.GITHUB_REPOSITORY;
  const sha = env.GITHUB_SHA;
  const runId = env.GITHUB_RUN_ID;
  const workflowRepository = env.WORKFLOW_REPOSITORY;
  const workflowSha = env.WORKFLOW_SHA;
  if (!env.GITHUB_TOKEN || !repo || !sha || !/^\d+$/.test(runId ?? '') || !workflowRepository || !workflowSha) {
    return none('the token, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_RUN_ID, WORKFLOW_REPOSITORY or WORKFLOW_SHA is empty');
  }
  let languages;
  try { languages = JSON.parse(env.LANGUAGES ?? ''); } catch { /* refused below */ }
  if (!Array.isArray(languages) || !languages.length || !languages.every((l) => LANGUAGES.has(l))) {
    return none(`the languages ${JSON.stringify(env.LANGUAGES ?? '')} are not a list of ${[...LANGUAGES].join(', ')}`);
  }
  const root = `${String(env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '')}/repos/${repo}/actions`;
  const get = async (p, what) => {
    let res;
    try {
      res = await fetchImpl(`${root}${p}`, {
        headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${env.GITHUB_TOKEN}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'codeql-reuse' },
        signal: AbortSignal.timeout(REQUEST_MS),
      });
    } catch (e) {
      throw new Error(`could not read ${what}: the request failed (${e?.message ?? e})`);
    }
    if (res.status !== 200) throw new Error(`could not read ${what}: GitHub answered ${res.status}`);
    try { return await res.json(); } catch { throw new Error(`could not read ${what}: the answer is not JSON`); }
  };
  try {
    const self = await get(`/runs/${runId}`, 'this run');
    const workflowId = self?.workflow_id;
    if (!Number.isSafeInteger(workflowId)) return none('this run names no workflow');
    const query = new URLSearchParams({ event: 'merge_group', head_sha: sha, status: 'success', per_page: '100' });
    const runs = (await get(`/workflows/${workflowId}/runs?${query}`, 'the queued runs of this commit'))?.workflow_runs;
    if (!Array.isArray(runs)) return none('the queued runs are no list');
    const refused = [];
    for (const r of runs) {
      const fault = runFault(r, { sha, workflowId, workflowRepository, workflowSha })
        ?? artifactFault(await get(`/runs/${r.id}/artifacts?per_page=100`, `the artifacts of run ${r.id}`), r, { sha, languages });
      if (fault) { refused.push(`run ${r?.id}: ${fault}`); continue; }
      write(`run=${r.id}\n`);
      say(`reused run ${r.id}: the merge queue's analysis of ${sha} by the shared scan at ${workflowSha}`);
      return 0;
    }
    return none(refused.length ? refused.join('; ') : `no queued run of ${sha} is listed`);
  } catch (e) {
    return none(e?.message ?? String(e));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((code) => { process.exitCode = code; });
}
