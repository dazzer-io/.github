#!/usr/bin/env node
// Holds that a change adding one job to the security scan's workflow changes nothing else of it.
// That file runs on every pull request of every gated repository, so an edit beside the new job
// would reach them all unseen. It runs by hand or in a change's own proof, never in the workflow.
//
// It reads .github/workflows/security-scan.yml at HEAD and at --base, cuts the named job out of
// HEAD's (its key line through its last line, and the one empty line parting it from the next job)
// and compares what is left with the base's, byte for byte. The jobs must be the base's own, in
// order, with the named one added once, right after --after. The job's own text is not judged here.
//
// usage: outside-job.mjs --job <key> --after <key> --base <ref>
// Exits 0 when nothing else differs, 1 when something does, 2 when it could not read.

import { spawnSync } from 'node:child_process';
import { isMap, isScalar, parseDocument } from 'yaml';

const WORKFLOW = '.github/workflows/security-scan.yml';

class Unread extends Error {}

function textAt(ref) {
  const { status, stdout, stderr } = spawnSync('git', ['show', `${ref}:${WORKFLOW}`], { maxBuffer: 64 * 1024 * 1024 });
  if (status !== 0) throw new Unread(`${WORKFLOW} cannot be read at ${ref}: ${String(stderr ?? '').trim()}`);
  const text = stdout.toString('utf8');
  // Two files holding different broken bytes would read as the same text.
  if (!Buffer.from(text, 'utf8').equals(stdout)) throw new Unread(`${WORKFLOW} at ${ref} is not UTF-8 text`);
  return text;
}

// The jobs map's entries, as the YAML reader gives them with their place in the text.
function jobsOf(text, ref) {
  const doc = parseDocument(text);
  if (doc.errors.length) throw new Unread(`${WORKFLOW} at ${ref} does not read as YAML: ${doc.errors[0].message.split('\n')[0]}`);
  const jobs = doc.get('jobs', true);
  if (!isMap(jobs) || !jobs.items.every(({ key }) => isScalar(key))) throw new Unread(`${WORKFLOW} at ${ref} has no map of jobs`);
  return jobs.items;
}

// Why HEAD's text is more than the base's with the one job added, or null when it is not.
function differs(head, base, job, after) {
  const items = jobsOf(head, 'HEAD');
  const keys = items.map(({ key }) => String(key.value));
  const want = jobsOf(base, 'the base').map(({ key }) => String(key.value));
  const at = want.indexOf(after);
  if (at < 0) return `the base has no job ${after}`;
  want.splice(at + 1, 0, job);
  if (keys.join('\n') !== want.join('\n')) return `its jobs are ${keys.join(', ')}, where the base's with ${job} after ${after} are ${want.join(', ')}`;

  const { key, value } = items[at + 1];
  const start = head.lastIndexOf('\n', key.range[0]) + 1;
  const last = head.slice(0, value?.range?.[1] ?? key.range[1]).trimEnd().length;
  const newline = head.indexOf('\n', last);
  let end = newline < 0 ? head.length : newline + 1;
  if (head[end] === '\n') end += 1;
  const left = head.slice(0, start) + head.slice(end);
  if (left === base) return null;

  const [ours, theirs] = [left.split('\n'), base.split('\n')];
  const line = ours.findIndex((text, index) => text !== theirs[index]);
  const where = line < 0 ? ours.length : line;
  return `with the job cut out, it first differs from the base at line ${where + 1}: ${JSON.stringify(ours[where] ?? null)}, where the base has ${JSON.stringify(theirs[where] ?? null)}`;
}

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  const value = at < 0 ? undefined : process.argv[at + 1];
  if (!value || value.startsWith('-')) throw new Unread(`--${name} is missing; usage: outside-job.mjs --job <key> --after <key> --base <ref>`);
  return value;
}

try {
  const [job, after, base] = ['job', 'after', 'base'].map(option);
  const why = differs(textAt('HEAD'), textAt(base), job, after);
  if (why) {
    console.error(`the workflow differs outside the ${job} job: ${why}`);
    process.exitCode = 1;
  } else {
    console.log(`${WORKFLOW} is the one at ${base} with the job ${job} added after ${after}, and nothing else`);
  }
} catch (error) {
  if (!(error instanceof Unread)) throw error;
  console.error(`outside-job: ${error.message}`);
  process.exitCode = 2;
}
