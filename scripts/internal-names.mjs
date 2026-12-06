#!/usr/bin/env node
// Reads this repository for the organisation's internal names: a machinery phrase in any file git
// tracks, and a workflow file name or a setting prefix in the comments of
// .github/workflows/decide-tests.yml and scripts/actionlint.mjs. The workflow file names and the
// prefixes are also this repository's own shared workflows and the settings their callers set, so
// only those comments, which explain the check to a reader, are read for them.
//
//   node scripts/internal-names.mjs [--list <file>] [--root <dir>]
//
// The list (scripts/internal-names.json unless --list names another) is keyed as the leak check's
// name list is (leak-check/hashes.mjs): { keyCheck, machinery, workflowFiles, prefixes }, each entry
// the HMAC-SHA256, under the organisation secret LEAK_CHECK_KEY, of a phrase as wordsOf joins it
// (a prefix as written, lower-case, ending in its underscore), so without the key nobody can confirm
// a guessed phrase from it. The key is read from the environment, never from an argument. It stops
// red saying "no key" with no key, "the key does not match the list" under another key, and on a
// list carrying any other field, a salt, an entry that is not 64 hex characters or an empty list.
// A finding is named by file and hash, never by the phrase, and exits 1.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyCheck, oneWay } from '../leak-check/hashes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LISTS = ['machinery', 'workflowFiles', 'prefixes'];
const HASH = /^[0-9a-f]{64}$/;
const COMMENTED = [['.github/workflows/decide-tests.yml', /^\s*#\s?/], ['scripts/actionlint.mjs', /^\s*\/\/\s?/]];

// Words as a phrase is held: lower-case, split at anything that is not a letter or digit (so a
// hyphen, underscore or dot separates words), each with a trailing plural s removed.
export const wordsOf = (text) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

// The comment text alone, its lines joined, so a phrase broken across two lines is still read.
const commentsOf = (text, mark) => text.split('\n').filter((l) => mark.test(l)).map((l) => l.replace(mark, '')).join(' ');

// Reads the list at `file` under `key`: { machinery, workflowFiles, prefixes }, each a Set; throws
// otherwise. A refusal names an entry by its place, never by what it holds.
export function loadNames(file, key) {
  keyCheck(key); // throws "no key" with no key
  let list;
  try { list = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`could not read the internal-names list (${e.code ?? 'not JSON'})`); }
  if (list === null || typeof list !== 'object' || Array.isArray(list)) throw new Error(`the internal-names list is not an object holding keyCheck, ${LISTS.join(', ')}`);
  const bad = [];
  for (const field of Object.keys(list)) {
    if (field === 'salt') bad.push('it carries a salt, so it was made with no key and anyone can check a guess against it');
    else if (field !== 'keyCheck' && !LISTS.includes(field)) bad.push(`it carries the field ${JSON.stringify(field)}, outside keyCheck, ${LISTS.join(', ')}`);
  }
  if (typeof list.keyCheck !== 'string' || !HASH.test(list.keyCheck)) bad.push('its keyCheck is missing or not a 64-character hex hash, so a wrong key would read it clean');
  for (const name of LISTS) {
    if (!Array.isArray(list[name]) || !list[name].length) { bad.push(`${name} is not a list holding a hash`); continue; }
    list[name].forEach((e, i) => { if (typeof e !== 'string' || !HASH.test(e)) bad.push(`${name}[${i}] is not a 64-character hex hash`); });
  }
  if (bad.length) throw new Error(`the internal-names list: ${bad.join('; ')}`);
  if (list.keyCheck !== keyCheck(key)) throw new Error('the key does not match the list: it was made under another key, so every phrase would miss');
  return Object.fromEntries(LISTS.map((name) => [name, new Set(list[name])]));
}

// Every internal name in text, as its keyed hash: each run of one to three words (phrases), and
// each word's part up to and including each underscore (prefixes).
export function internalIn(text, key, phrases, prefixes) {
  const found = new Set();
  const words = wordsOf(text);
  words.forEach((_, i) => {
    for (let n = 1; n <= 3 && i + n <= words.length; n += 1) { const h = oneWay(words.slice(i, i + n).join(' '), key); if (phrases.has(h)) found.add(h); }
  });
  if (prefixes.size) {
    for (const w of text.toLowerCase().split(/[^a-z0-9_]+/)) {
      for (let at = w.indexOf('_'); at !== -1; at = w.indexOf('_', at + 1)) { const h = oneWay(w.slice(0, at + 1), key); if (prefixes.has(h)) found.add(h); }
    }
  }
  return [...found];
}

export function main(argv, { env = process.env, out = console.log, err = console.error } = {}) {
  const args = [...argv];
  let list = path.join(HERE, 'internal-names.json');
  let root = path.join(HERE, '..');
  while (args.length) {
    const a = args.shift();
    if (a === '--list' && args.length) list = args.shift();
    else if (a === '--root' && args.length) root = args.shift();
    else { err(`internal-names: unknown argument ${a}; give [--list <file>] [--root <dir>]`); return 2; }
  }
  const key = env.LEAK_CHECK_KEY;
  try {
    const names = loadNames(list, key);
    const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
    if (listed.status !== 0) throw new Error(`git could not list the tracked files: ${listed.stderr || listed.error?.message}`);
    const files = listed.stdout.split('\0').filter((f) => f && existsSync(path.join(root, f)));
    if (!files.length) throw new Error('git lists no tracked file to read: a read of nothing is never clean');
    const findings = [];
    for (const f of files) for (const h of internalIn(readFileSync(path.join(root, f), 'utf8'), key, names.machinery, new Set())) findings.push(`${f}: a machinery phrase (hash ${h})`);
    const phrases = new Set([...names.machinery, ...names.workflowFiles]);
    for (const [f, mark] of COMMENTED) {
      if (!existsSync(path.join(root, f))) throw new Error(`could not read ${f}, whose comments are read`);
      const comments = commentsOf(readFileSync(path.join(root, f), 'utf8'), mark);
      if (!comments.trim()) throw new Error(`${f} carries no comment to read`);
      for (const h of internalIn(comments, key, phrases, names.prefixes)) findings.push(`${f}: an internal name in its comments (hash ${h})`);
    }
    if (findings.length) {
      err(`internal-names: ${findings.length} finding(s), each named by file and keyed hash:\n${findings.join('\n')}`);
      return 1;
    }
    out(`internal-names: ${files.length} tracked files and the comments of ${COMMENTED.length} files read; no internal name found`);
    return 0;
  } catch (e) {
    err(`internal-names: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
