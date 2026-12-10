#!/usr/bin/env node
// CodeQL complete, its second half: after the analysis and the upload succeeded, reads the
// code-scanning alerts of the ref the scan judged and of its base, and fails on every serious
// alert open on the judged ref and not open on the base, naming each. GitHub's own "CodeQL"
// result check, which did this on a pull request, is never posted on a merge-queue copy, so a
// caller requiring only it let a new serious finding through the queue; this script runs on both.
//
// Which refs. The judged ref is the one the upload stored the analysis under:
//   - pull_request: refs/pull/<number>/merge, against the pull request's base branch;
//   - merge_group: the queue's own ref (refs/heads/gh-readonly-queue/...), its head_ref, against
//     the queue's base_ref (refs/heads/main for a queue onto main);
//   - any other event (a push): the run's GITHUB_REF, against the repository's default branch; a
//     push to the default branch is its own base, so nothing on it is new.
//
// What counts as serious: an alert whose rule's security severity is high or critical, or whose
// rule's severity is error. What counts as new: its alert number is not among the open alerts of
// the base. A warning, a note, a medium or low finding, and a serious alert already open on the
// base pass, the last ones named as a notice.
//
// Fails closed. Each list is GET /repos/{owner}/{repo}/code-scanning/alerts with tool_name=CodeQL,
// state=open, per_page=100 and the ref, following Link rel="next" to the end. An answer that is
// not 200, a body that is not a JSON list, a next link that does not parse, leaves this API or
// repeats a page, and a ref with no CodeQL analysis stored (GET .../code-scanning/analyses; for
// the judged ref, none of the judged commit, GITHUB_SHA) each fail the check, saying which and
// why: the upload waits for code scanning to process its results, so by now a missing analysis
// is unknown, never clean. One exception: a pull request's or queue's base branch that holds no
// analysis at all (no scan ever ran on it, as under a pull request stacked on another branch) is
// replaced by the default branch the event names, said in a notice, and the change is judged
// against that; with no analysis there either, the check fails as above.
//
// It reads the run's own token (GITHUB_TOKEN, the workflow's github.token, never a person's) and
// the run's context (GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_REF,
// GITHUB_SHA, GITHUB_API_URL); nothing here names an organisation or a repository. The pure part
// is exported for the tests; run() takes a fetch, so the tests feed it a stand-in API.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TITLE = 'CodeQL complete';
export const SERIOUS_SECURITY = new Set(['high', 'critical']);
export const SERIOUS_SEVERITY = 'error';
export const PER_PAGE = 100;
// More pages than this is no list this check can hold in mind: refused, never cut short.
export const MAX_PAGES = 100;
const REQUEST_MS = 30000;

// A failure this check names: the why, said as it is.
export class Unknown extends Error {}

export function isSerious(alert) {
  const rule = alert?.rule ?? {};
  const security = String(rule.security_severity_level ?? '').toLowerCase();
  const severity = String(rule.severity ?? '').toLowerCase();
  return SERIOUS_SECURITY.has(security) || severity === SERIOUS_SEVERITY;
}

// The serious alerts open on the judged ref whose number is not open on the base.
export function newSerious(judged, base) {
  const onBase = new Set(base.map((a) => a?.number));
  return judged.filter((a) => isSerious(a) && !onBase.has(a?.number));
}

// The default branch the event names, as a ref, or null when it names none.
const defaultOf = (event) => {
  const branch = event?.repository?.default_branch;
  return typeof branch === 'string' && branch ? `refs/heads/${branch}` : null;
};

// The judged ref and its base, from the event the caller was started by; for a pull request or a
// merge-queue copy also the default branch, read in place of a base that holds no analysis.
export function refsOf({ eventName, event, ref }) {
  if (eventName === 'pull_request') {
    const number = event?.pull_request?.number;
    const base = event?.pull_request?.base?.ref;
    if (!Number.isInteger(number) || typeof base !== 'string' || !base) {
      throw new Unknown('the pull_request event names no pull request number or base branch, so the refs to read are unknown');
    }
    return { judged: `refs/pull/${number}/merge`, base: base.startsWith('refs/') ? base : `refs/heads/${base}`, fallback: defaultOf(event) };
  }
  if (eventName === 'merge_group') {
    const head = event?.merge_group?.head_ref;
    const base = event?.merge_group?.base_ref;
    if (typeof head !== 'string' || !head || typeof base !== 'string' || !base) {
      throw new Unknown('the merge_group event names no head_ref or base_ref, so the refs to read are unknown');
    }
    return { judged: head, base, fallback: defaultOf(event) };
  }
  const branch = event?.repository?.default_branch;
  if (typeof ref !== 'string' || !ref || typeof branch !== 'string' || !branch) {
    throw new Unknown(`the ${eventName || 'unnamed'} event names no ref or no default branch, so the refs to read are unknown`);
  }
  return { judged: ref, base: `refs/heads/${branch}` };
}

// The URL of Link's rel="next", or null when there is none.
export function nextOf(link) {
  if (!link) return null;
  for (const part of String(link).split(',')) {
    const m = part.match(/^\s*<([^>]*)>\s*;(.*)$/);
    if (!m) {
      if (/rel="?next"?/.test(part)) return { broken: part.trim() };
      continue;
    }
    if (/(^|;)\s*rel="?next"?\s*(;|$)/.test(m[2])) return { url: m[1] };
  }
  return null;
}

export function escapeData(s) {
  return String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function client({ api, token, fetchImpl }) {
  const root = String(api).replace(/\/+$/, '');
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28',
    'user-agent': 'codeql-complete',
  };
  async function get(url, what) {
    let res;
    try {
      res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(REQUEST_MS) });
    } catch (e) {
      throw new Unknown(`could not read ${what}: the request failed (${e?.message ?? e})`);
    }
    const text = await res.text().catch(() => '');
    if (res.status !== 200) {
      let said = '';
      try { said = JSON.parse(text)?.message ?? ''; } catch { /* said stays empty */ }
      throw new Unknown(`could not read ${what}: GitHub answered ${res.status}${said ? ` (${said})` : ''}`);
    }
    let body;
    try { body = JSON.parse(text); } catch {
      throw new Unknown(`could not read ${what}: the answer is not JSON`);
    }
    if (!Array.isArray(body)) throw new Unknown(`could not read ${what}: the answer is not a list`);
    return { body, link: res.headers.get('link') };
  }
  const path = (p, query) => `${root}${p}?${new URLSearchParams(query)}`;
  return {
    root,
    // Every page of a list, following Link rel="next" within this API alone.
    async all(p, query, what) {
      const seen = new Set();
      const out = [];
      let url = path(p, query);
      for (let page = 1; url; page++) {
        if (page > MAX_PAGES) throw new Unknown(`could not read ${what}: more than ${MAX_PAGES} pages`);
        seen.add(url);
        const { body, link } = await get(url, what);
        out.push(...body);
        const next = nextOf(link);
        if (!next) break;
        let parsed = null;
        try { parsed = next.url ? new URL(next.url) : null; } catch { /* broken below */ }
        if (!parsed) throw new Unknown(`could not read ${what}: a broken next link, ${next.url ?? next.broken}`);
        if (!parsed.href.startsWith(`${root}/`)) throw new Unknown(`could not read ${what}: the next link ${parsed.href} leaves ${root}, so it is not followed`);
        if (seen.has(parsed.href)) throw new Unknown(`could not read ${what}: the next link ${parsed.href} repeats a page already read`);
        url = parsed.href;
      }
      return out;
    },
    async one(p, query, what) {
      return (await get(path(p, query), what)).body;
    },
  };
}

const where = (a) => {
  const loc = a?.most_recent_instance?.location ?? {};
  return `${loc.path ?? 'an unknown file'}${loc.start_line ? `:${loc.start_line}` : ''}`;
};
const level = (a) => a?.rule?.security_severity_level || a?.rule?.severity || 'unknown severity';
const named = (a) => `#${a?.number} ${a?.rule?.id ?? 'an unnamed rule'} (${level(a)}) at ${where(a)}`;

// The check. Returns its exit status; every line it says goes through `say`.
export async function run({ env = process.env, fetchImpl = globalThis.fetch, say = (l) => console.log(l), readEvent = (p) => JSON.parse(fs.readFileSync(p, 'utf8')) } = {}) {
  const error = (m) => say(`::error title=${TITLE}::${escapeData(m)}`);
  try {
    const token = env.GITHUB_TOKEN;
    const repo = env.GITHUB_REPOSITORY;
    if (!token) throw new Unknown('no token was handed to the check (GITHUB_TOKEN is empty), so the alerts cannot be read');
    if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) throw new Unknown(`GITHUB_REPOSITORY reads ${JSON.stringify(repo ?? '')}, so the repository to read is unknown`);
    let event;
    try { event = readEvent(env.GITHUB_EVENT_PATH); } catch (e) {
      throw new Unknown(`could not read the event at GITHUB_EVENT_PATH (${e?.message ?? e}), so the refs to read are unknown`);
    }
    const refs = refsOf({ eventName: env.GITHUB_EVENT_NAME, event, ref: env.GITHUB_REF });
    const { judged } = refs;
    const sha = env.GITHUB_SHA;
    if (!sha) throw new Unknown('GITHUB_SHA is empty, so the commit judged is unknown');
    const gh = client({ api: env.GITHUB_API_URL || 'https://api.github.com', token, fetchImpl });
    const scanning = `/repos/${repo}/code-scanning`;

    // An analysis of the judged commit on the judged ref, and one on the base: without them an
    // empty list of alerts says nothing.
    const ofJudged = await gh.one(`${scanning}/analyses`, { tool_name: 'CodeQL', ref: judged, sha, per_page: '1' }, `the CodeQL analyses of ${judged} at ${sha}`);
    if (!ofJudged.length) throw new Unknown(`no CodeQL analysis of ${sha} is stored for ${judged}, so its alerts are unknown, never clean`);
    // A base no scan ran on (the branch under a stacked pull request) gives way to the default
    // branch: what is open there is not this change's, and what is new against it still fails.
    let base = refs.base;
    if (base !== judged) {
      const analysed = async (ref) => (await gh.one(`${scanning}/analyses`, { tool_name: 'CodeQL', ref, per_page: '1' }, `the CodeQL analyses of ${ref}`)).length > 0;
      if (!(await analysed(base))) {
        const fallback = refs.fallback;
        if (!fallback || fallback === base || fallback === judged) throw new Unknown(`no CodeQL analysis is stored for the base ${base}, so which alerts are already open there is unknown`);
        if (!(await analysed(fallback))) throw new Unknown(`no CodeQL analysis is stored for the base ${base} nor for the default branch ${fallback}, so which alerts are already open there is unknown`);
        say(`::notice title=${TITLE}::${escapeData(`no CodeQL analysis is stored for the base ${base}, so this change is judged against the default branch ${fallback}: a serious alert open there is not this change's`)}`);
        base = fallback;
      }
    }

    const alerts = (ref) => gh.all(`${scanning}/alerts`, { tool_name: 'CodeQL', state: 'open', per_page: String(PER_PAGE), ref }, `the open code-scanning alerts of ${ref}`);
    const onJudged = await alerts(judged);
    const onBase = base === judged ? onJudged : await alerts(base);

    const found = newSerious(onJudged, onBase);
    const kept = onJudged.filter(isSerious).filter((a) => !found.includes(a));
    for (const a of kept) say(`::notice title=${TITLE}::${escapeData(`serious alert ${named(a)} is open on ${judged} and already open on ${base}, so it is not this change's`)}`);
    for (const a of found) error(`new serious finding ${named(a)}: open on ${judged} and not on ${base}`);
    if (found.length) {
      error(`${found.length} new serious finding(s) on ${judged}; each is named above, and fixing it or dismissing it on code scanning with a reason clears this check`);
      return 1;
    }
    say(escapeData(`Nothing serious is open on ${judged} that is not open on ${base}: ${onJudged.length} open alert(s) read, ${kept.length} serious and already on the base.`));
    return 0;
  } catch (e) {
    if (!(e instanceof Unknown)) throw e;
    error(`${e.message}; the findings are unknown, so this check fails`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((code) => { process.exitCode = code; }, (e) => {
    console.log(`::error title=${TITLE}::${escapeData(`the check stopped: ${e?.stack ?? e}`)}`);
    process.exitCode = 1;
  });
}
