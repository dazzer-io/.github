// The leak scanner: it reads every file git tracks and the tip of every branch, tag and pull
// request ref a remote serves, matches the names the one-way hash list holds (hashes.mjs) in file
// contents, in file and folder names and in ref names, refuses a finding in the tracked files or
// their names that known.json does not accept, and records its counts as one notice titled
// "Leak check". Text is normalised before matching (format characters removed, NFKC), so a name
// split by an invisible character or written in fullwidth or decomposed letters is still found. A
// file that is not UTF-8 text (UTF-16, a stray Windows-1252 byte, a NUL) is read as bytes, matched
// in every decoding that could show a name, and named; a file it could not open is named and
// counted unread, and refuses the run; a run that read no file refuses as "read nothing"; a ref the
// fetch could not serve is unknown with its name, never zero findings; and with no one-way hash
// list, or no key to read it with (LEAK_CHECK_KEY), it stops before reading anything. No output
// repeats a name it found: a finding is told by file, line, kind and the one-way hash it matched,
// and a path or ref holding a name is printed with that segment "[hidden]".
//
// With --history it also reads every blob reachable from what is served (readHistory): HEAD, the
// remote branches, the tags and the branches and tags fetched from --refs, never a pull request ref
// or a local-only branch; with the list and
// with personal(), the detectors that need no list (a member-id field, an email address, a phone
// number); a finding there is named by commit, path and line and refuses the run unless known.json
// accepts it by commit and path, and a shallow clone refuses it, naming fetch-depth: 0.
//
// From the command line:
//   node leak-check/scan.mjs --hashes <hashes.json> [--known <known.json>] [--repository <owner/name>]
//                            [--owner <owner>] [--root <folder>] [--refs <remote>] [--history] [<file>...]
// The list is keyed: the key is read from the environment, LEAK_CHECK_KEY, never from an argument.
// With no files named it reads every file git tracks under --root. It exits 1 on a refused hash
// list or known-findings list, on a new finding in the files or their names, on a file it could
// not open, or when it read no file (verdict decides both what it prints and its exit); findings
// on refs, which a change cannot remove, are counted and named but refuse nothing. Without --refs
// the notice says the refs were not read.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KINDS, loadList, normalise, oneWay, spaced } from './hashes.mjs';

const decoder = new TextDecoder('utf-8', { fatal: true });
const LOSSY = ['utf-8', 'utf-16le', 'utf-16be'].map((e) => new TextDecoder(e));
const HASH = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{7,40}$/;
export const KNOWN_REFUSAL = 'no known-findings list';
// The kinds personal() finds with no list: they carry no hash, and known.json accepts them by path and kind.
export const PERSONAL = { 'member-ids': 'a member-id field', emails: 'an email address', phones: 'a phone number' };
export const WHAT = { repositories: 'a private repository name', people: 'a private person\'s name', addresses: 'a private address', ...PERSONAL };

// The texts to match in `bytes`: { texts, bytes }. UTF-8 text with no NUL is one text; anything
// else (UTF-16 with or without a byte-order mark, a stray Windows-1252 byte, a NUL, an image) is
// read as bytes, in every decoding that could show a name: UTF-8 with bad bytes replaced, Latin-1,
// and UTF-16 both ways. A binary holding no name matches in none of them and passes.
export function decodings(bytes) {
  if (!bytes.includes(0)) {
    try { return { texts: [decoder.decode(bytes)], bytes: false }; } catch { /* read as bytes below */ }
  }
  const latin1 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1');
  return { texts: [...LOSSY.map((d) => d.decode(bytes)), latin1], bytes: true };
}

// The findings in every text of one file, each once.
export function matchTexts(match, texts, filePath) {
  const found = new Map();
  for (const text of texts) for (const f of match(text, filePath)) found.set(`${f.line}:${f.kind}:${f.hash}`, f);
  return [...found.values()].sort((a, b) => a.line - b.line || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

// Reads each path under `root`: { read: [{ path, texts, bytes }], unread: [{ path, why }] }; only a
// file it could not open is unread.
export function readFiles(root, paths) {
  const read = [];
  const unread = [];
  for (const p of paths) {
    let bytes;
    try { bytes = readFileSync(path.join(root, p)); } catch (e) { unread.push({ path: p, why: `could not open it (${e.code ?? 'unreadable'})` }); continue; }
    read.push({ path: p, ...decodings(bytes) });
  }
  return { read, unread };
}

// ---------- matching ----------

const lineStarts = (text) => {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
};
const lineAt = (starts, index) => {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= index) lo = mid; else hi = mid - 1; }
  return lo + 1;
};
const MAX_PARTS = 8;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Text is matched in two readings (hashes.mjs): normalise, format characters removed, and spaced,
// format characters turned into spaces; both apply NFKC.
export { normalise, spaced };

const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const HOST = /(?<![A-Za-z0-9._%+@-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}(?![A-Za-z0-9@-]|\.[A-Za-z0-9])/g;
// A host and each parent domain of it holding at least one dot: cdn.eu.example.org, eu.example.org, example.org.
const parents = (host) => { const l = host.split('.'); return l.slice(0, -1).map((_, i) => l.slice(i).join('.')); };

// A matcher over the loaded list (hashes.loadList), hashing under its key: match(text, path) gives
// the findings in text as [{ path, line, kind, hash }], one per line, kind and hash. A private repository is matched as
// <owner>/<name>, or alone when its name holds a hyphen (so a name that is also a word is matched
// only beside its owner); a person as two or three words in a row, in any case and across a line
// break; an address whole or by its domain, unless it is one of the role addresses, and a listed
// domain wherever it stands as a hostname (in a URL, bare, or as a subdomain's parent).
// match.names(path) gives the findings in a path's file and folder names, or a ref's name: the
// whole path and each of its segments, a segment also with its - _ . read as spaces, as
// [{ path, line: 0, kind, hash, in: 'name' }].
// match.hide(path) gives the path to print: each segment a private name touches is "[hidden]".
// phrases, a caller's own keyed list, adds two kinds: phrases.words, each a run of one to three words
// (split on Unicode letters and digits, so - _ . and spaces all separate them) joined by one space,
// and phrases.prefixes, each a word's part up to and including an underscore. A word of more than
// three letters ending in one s, not ss, is read without it, as such a list is made, so a plural
// matches its singular.
export function matcher(list, { roles = [], owner = 'dazzer-io', phrases = {} } = {}) {
  const { key } = list;
  const sets = { ...list, phrases: phrases.words, prefixes: phrases.prefixes };
  const roleSet = new Set(roles.map((r) => r.trim().toLowerCase()));
  const hashOf = new Map();
  const hash = (s) => { let h = hashOf.get(s); if (h === undefined) { h = oneWay(s, key); hashOf.set(s, h); } return h; };
  const ownerAt = new RegExp(`(?<![\\w.-])${escape(owner)}/([A-Za-z0-9._-]+)`, 'gi');
  // Every hit in normalised text, as { kind, hash, start, end }.
  const hits = (text) => {
    const out = [];
    const add = (kind, h, start, end) => { if (sets[kind]?.has(h)) out.push({ kind, hash: h, start, end }); };
    if (list.repositories?.size) {
      for (const m of text.matchAll(ownerAt)) add('repositories', hash(m[1].replace(/\.git$/i, '').replace(/\.+$/, '')), m.index, m.index + m[0].length);
      for (const m of text.matchAll(/[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)+/g)) {
        const parts = m[0].split('-');
        let from = m.index;
        for (let i = 0; i < parts.length - 1; i += 1) {
          for (let j = i + 2; j <= Math.min(parts.length, i + MAX_PARTS); j += 1) {
            const name = parts.slice(i, j).join('-');
            add('repositories', hash(name), from, from + name.length);
          }
          from += parts[i].length + 1;
        }
      }
    }
    if (list.people?.size) {
      const words = [...text.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)].map((m) => ({ word: m[0].replace(/['’]s$/i, '').replace(/[-'’]+$/, ''), index: m.index, end: m.index + m[0].length }));
      for (let i = 0; i < words.length - 1; i += 1) {
        add('people', hash(`${words[i].word} ${words[i + 1].word}`), words[i].index, words[i + 1].end);
        if (i + 2 < words.length) add('people', hash(`${words[i].word} ${words[i + 1].word} ${words[i + 2].word}`), words[i].index, words[i + 2].end);
      }
    }
    if (list.addresses?.size) {
      const byDomain = (host, start, end) => {
        const h = parents(host.toLowerCase()).map(hash).find((x) => list.addresses.has(x));
        if (h) add('addresses', h, start, end);
      };
      for (const m of text.matchAll(EMAIL)) {
        const address = m[0].toLowerCase();
        if (roleSet.has(address)) continue;
        const whole = hash(address);
        if (list.addresses.has(whole)) add('addresses', whole, m.index, m.index + m[0].length);
        else byDomain(m[1], m.index, m.index + m[0].length);
      }
      for (const m of text.matchAll(HOST)) byDomain(m[0], m.index, m.index + m[0].length);
    }
    if (sets.phrases?.size) {
      const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => {
        const w = m[0].toLowerCase();
        return { word: w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w, index: m.index, end: m.index + m[0].length };
      });
      words.forEach((w, i) => {
        for (let n = 1; n <= 3 && i + n <= words.length; n += 1) add('phrases', hash(words.slice(i, i + n).map((x) => x.word).join(' ')), w.index, words[i + n - 1].end);
      });
    }
    if (sets.prefixes?.size) {
      for (const m of text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
        const w = m[0].toLowerCase();
        for (let at = w.indexOf('_'); at !== -1; at = w.indexOf('_', at + 1)) add('prefixes', hash(w.slice(0, at + 1)), m.index, m.index + m[0].length);
      }
    }
    return out;
  };
  const match = (raw, filePath) => {
    const found = new Map();
    for (const text of new Set([normalise(raw), spaced(raw)])) {
      const starts = lineStarts(text);
      for (const h of hits(text)) {
        const line = lineAt(starts, h.start);
        const key = `${line}:${h.kind}:${h.hash}`;
        if (!found.has(key)) found.set(key, { path: filePath, line, kind: h.kind, hash: h.hash });
      }
    }
    return [...found.values()].sort((a, b) => a.line - b.line || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  };
  // The hits in a path and in each of its segments, with each segment they touch.
  const readingHits = (text) => {
    const segs = [];
    let at = 0;
    for (const seg of text.split('/')) { segs.push({ seg, start: at, end: at + seg.length }); at += seg.length + 1; }
    // Each segment is read as written and with its - _ . read as spaces, so Jo-Doe.md is Jo Doe.
    const inSeg = (s, seg) => hits(seg).map((h) => ({ ...h, start: h.start + s.start, end: h.end + s.start }));
    const all = [...hits(text), ...segs.flatMap((s) => [...inSeg(s, s.seg), ...inSeg(s, s.seg.replace(/[-_.]/g, ' '))])];
    return { segs, all };
  };
  // Both readings of a path: every hit, the segments as normalise leaves them, and the index of
  // each segment a hit touches in either reading (both readings hold the same segments).
  const pathHits = (p) => {
    const readings = [...new Set([normalise(p), spaced(p)])].map(readingHits);
    const touched = new Set();
    for (const r of readings) r.segs.forEach((s, i) => { if (r.all.some((h) => h.start < s.end && h.end > s.start)) touched.add(i); });
    return { segs: readings[0].segs, all: readings.flatMap((r) => r.all), touched };
  };
  match.names = (p) => {
    const found = new Map();
    for (const h of pathHits(p).all) if (!found.has(`${h.kind}:${h.hash}`)) found.set(`${h.kind}:${h.hash}`, { path: p, line: 0, kind: h.kind, hash: h.hash, in: 'name' });
    return [...found.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  };
  match.hide = (p) => {
    const { segs, touched } = pathHits(p);
    if (!touched.size) return p;
    return segs.map((s, i) => (touched.has(i) ? '[hidden]' : s.seg)).join('/');
  };
  return match;
}

// ---------- personal data, with no list ----------

// A key ending member_id or MemberId holding a whole number, as JSON, YAML, JavaScript or SQL write it.
const MEMBER_ID = /\b\w*?member_?id["'`]?\s*[:=]\s*["']?\d+(?![\d.])/gi;
// An international number (+ and a country code, 9 to 15 digits in all) or a North American one
// written with its area code in brackets; a + inside base64 or a word is not a number's start.
const PHONE = /(?<![\w+/=.-])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)|(?<![\w)])\(\d{3}\) ?\d{3}-\d{4}(?!\w)/g;
const RESERVED = /(?:^|\.)(?:example\.(?:com|org|net)|users\.noreply\.github\.com)$|\.(?:example|invalid|test|localhost)$/;
const KNOWN_FILE = fileURLToPath(new URL('known.json', import.meta.url));
let knownBeside;

// The personal data in raw with no list to match: a member-id field, an email address and a phone
// number, as [{ path, line, kind }], never the text. An address at a reserved domain, a GitHub
// no-reply address or a role address known.json lists passes, and so does a finding known.json
// accepts by path and kind with no commit, naming this repository or none, as classify reads it.
// known is loadKnown's answer, known.json beside this file when none is given.
export function personal(raw, filePath, { known, repository } = {}) {
  if (!known) known = (knownBeside ??= loadKnown(KNOWN_FILE));
  const roles = new Set(known.roles.map((r) => r.trim().toLowerCase()));
  const accepted = new Set(known.findings.filter((k) => k.commit === undefined && k.path === filePath && (k.repository === undefined || k.repository === repository)).map((k) => k.kind));
  const starts = lineStarts(raw);
  const found = new Map();
  const add = (kind, index) => {
    if (accepted.has(kind)) return;
    const line = lineAt(starts, index);
    found.set(`${line}:${kind}`, { path: filePath, line, kind });
  };
  for (const m of raw.matchAll(MEMBER_ID)) add('member-ids', m.index);
  for (const m of raw.matchAll(EMAIL)) if (!RESERVED.test(m[1].toLowerCase()) && !roles.has(m[0].toLowerCase())) add('emails', m.index);
  for (const m of raw.matchAll(PHONE)) { const n = m[0].replace(/\D/g, '').length; if (n >= 9 && n <= 15) add('phones', m.index); }
  return [...found.values()].sort((a, b) => a.line - b.line);
}

// ---------- what is already known ----------

// Reads known.json: { roles, findings } where roles are the role addresses that are never findings
// and findings the accepted ones, each { repository?, path, kind, hash }; a kind personal() finds
// carries no hash, and an entry naming a commit accepts the history findings at that commit and
// path, of its kind and hash when it names them. Throws, saying KNOWN_REFUSAL and naming a bad entry
// by place, otherwise.
export function loadKnown(file) {
  const refuse = (why) => { throw new Error(`${KNOWN_REFUSAL}: ${why}`); };
  let known;
  try { known = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { refuse(`could not read the known-findings list as JSON (${e.code ?? 'not JSON'})`); }
  if (known === null || typeof known !== 'object' || Array.isArray(known)) refuse('the known-findings list is not an object holding findings');
  const bad = [];
  const roles = known['role-addresses'] ?? [];
  if (!Array.isArray(roles)) bad.push('role-addresses is not a list');
  else roles.forEach((r, i) => { if (typeof r !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(r)) bad.push(`role-addresses[${i}] is not an address`); });
  const findings = known.findings ?? [];
  if (!Array.isArray(findings)) bad.push('findings is not a list');
  else findings.forEach((f, i) => {
    if (f === null || typeof f !== 'object') { bad.push(`findings[${i}] is not an object`); return; }
    if (typeof f.path !== 'string' || !f.path) bad.push(`findings[${i}] names no path`);
    const kinds = [...KINDS, ...Object.keys(PERSONAL)];
    const byCommit = f.commit !== undefined;
    if (byCommit && (typeof f.commit !== 'string' || !COMMIT.test(f.commit))) bad.push(`findings[${i}] names no commit of 7 to 40 hex characters`);
    if ((!byCommit || f.kind !== undefined) && !kinds.includes(f.kind)) bad.push(`findings[${i}] names no kind of ${kinds.join(', ')}`);
    if (((!byCommit && KINDS.includes(f.kind)) || f.hash !== undefined) && (typeof f.hash !== 'string' || !HASH.test(f.hash))) bad.push(`findings[${i}] holds no 64-character hex hash`);
    if (f.repository !== undefined && typeof f.repository !== 'string') bad.push(`findings[${i}] names no repository`);
    if (f.in !== undefined && f.in !== 'name') bad.push(`findings[${i}] is in something other than "name"`);
  });
  if (bad.length) refuse(`the known-findings list: ${bad.join('; ')}`);
  return { roles: Array.isArray(roles) ? roles : [], findings };
}

// Splits findings into { fresh, known }: a finding is known when an entry of known.json names its
// path, kind and hash, and either names this repository or none. A finding in a file or folder
// name is accepted only by an entry saying "in": "name".
export function classify(findings, known, repository) {
  const accepted = new Set(known.findings.filter((k) => k.commit === undefined && (k.repository === undefined || k.repository === repository)).map((k) => `${k.path}\n${k.kind}\n${k.hash}\n${k.in ?? ''}`));
  const fresh = [];
  const old = [];
  for (const f of findings) (accepted.has(`${f.path}\n${f.kind}\n${f.hash}\n${f.in ?? ''}`) ? old : fresh).push(f);
  return { fresh, known: old };
}

// The same split for history findings, each { commit, path, kind, hash? }: one is known when an
// entry names its commit (or the start of it) and path, of this repository or none, and its kind
// and hash when the entry names them. The path may be written as the run prints it, each segment a
// private name touches given as "[hidden]" (hide is the matcher's), so accepting an old finding in
// a folder named after a private repository never writes that name into known.json.
export function classifyHistory(findings, known, repository, hide = (p) => p) {
  const entries = known.findings.filter((k) => k.commit !== undefined && (k.repository === undefined || k.repository === repository));
  const fresh = [];
  const old = [];
  for (const f of findings) {
    const ok = entries.some((k) => f.commit.startsWith(k.commit) && (k.path === f.path || (k.path.includes('[hidden]') && k.path === hide(f.path))) && (k.kind === undefined || k.kind === f.kind) && (k.hash === undefined || k.hash === f.hash));
    (ok ? old : fresh).push(f);
  }
  return { fresh, known: old };
}

// ---------- refs ----------

// Reads each ref through `serve(ref)`, which returns its files as [{ path, texts | text, blob? }] or null,
// or throws. A read ref is { ref, state: 'read', findings, found }; a ref it could not serve is
// { ref, state: 'unknown', findings: null, why, named }, and so is a ref holding a file with no text
// (a missing object), never read clean. Files with the same blob id are matched once.
// The ref's own name is matched (a finding { path: null, in: 'ref name' }), and so is every file
// and folder name in its tree (in: 'name').
export async function readRefs(refs, serve, match) {
  const out = [];
  const byBlob = new Map();
  for (const ref of refs) {
    const named = (match.names?.(ref) ?? []).map(({ kind, hash }) => ({ path: null, line: 0, kind, hash, in: 'ref name' }));
    let files;
    try { files = await serve(ref); } catch (e) { out.push({ ref, state: 'unknown', findings: null, why: e.message || 'the fetch failed', named }); continue; }
    if (!Array.isArray(files)) { out.push({ ref, state: 'unknown', findings: null, why: 'the fetch served nothing', named }); continue; }
    const blind = files.filter((f) => !Array.isArray(f.texts) && typeof f.text !== 'string').length;
    if (blind) { out.push({ ref, state: 'unknown', findings: null, why: `${blind} of its ${files.length} files gave no text to read`, named }); continue; }
    const found = [...named];
    const paths = new Set();
    for (const f of files) {
      let hits = f.blob ? byBlob.get(f.blob) : undefined;
      if (!hits) {
        hits = matchTexts(match, f.texts ?? [f.text], f.path).map(({ line, kind, hash }) => ({ line, kind, hash }));
        if (f.blob) byBlob.set(f.blob, hits);
      }
      for (const h of hits) found.push({ path: f.path, ...h });
      paths.add(f.path);
    }
    for (const p of paths) found.push(...(match.names?.(p) ?? []));
    out.push({ ref, state: 'read', findings: found.length, found });
  }
  return out;
}

const git = (root, args, input) => {
  // Text answers are read as UTF-8; a blob batch (asked with input) stays bytes.
  const r = spawnSync('git', args, { cwd: root, input, ...(input === undefined ? { encoding: 'utf8' } : {}), maxBuffer: 1 << 30 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(String(r.stderr).trim().split('\n').pop() || `git ${args[0]} failed`);
  return r.stdout;
};
const SERVED = /^refs\/(?:heads|tags|pull)\//;
const LOCAL = 'refs/leak-check/';

// Reads the reply of git cat-file --batch: a Map of each object id to its texts (decodings), or
// null for an object git answered "missing" or with no size it could read; reading goes on past it.
export function readBatch(out) {
  const texts = new Map();
  let at = 0;
  while (at < out.length) {
    let nl = out.indexOf(10, at);
    if (nl === -1) nl = out.length;
    const [blob, type, size] = out.subarray(at, nl).toString().split(' ');
    const n = Number(size);
    if (type === 'missing' || !Number.isInteger(n) || n < 0 || nl + 1 + n > out.length) { if (blob) texts.set(blob, null); at = nl + 1; continue; }
    texts.set(blob, decodings(out.subarray(nl + 1, nl + 1 + n)).texts);
    at = nl + 1 + n + 1;
  }
  return texts;
}

// The refs `remote` serves, fetched under refs/leak-check/: { refs, serve } for readRefs. Throws
// when the remote cannot be listed. A ref the fetch did not bring is unknown. A complete checkout
// is fetched whole, so it stays complete and readHistory reads the served refs after; only one
// already shallow, whose history is not read, is fetched one commit deep.
export function remoteRefs(root, remote) {
  const refs = git(root, ['ls-remote', remote]).split('\n').map((l) => l.split('\t')[1]).filter((r) => r && SERVED.test(r) && !r.endsWith('^{}'));
  let fetchError = null;
  if (refs.length) {
    try {
      const depth = git(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true' ? ['--depth=1'] : [];
      // --prune drops a ref under refs/leak-check/ the remote no longer serves, so it is not read as served.
      git(root, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--prune', ...depth, remote,
        `+refs/heads/*:${LOCAL}heads/*`, `+refs/tags/*:${LOCAL}tags/*`, `+refs/pull/*:${LOCAL}pull/*`]);
    } catch (e) { fetchError = e.message; }
  }
  const texts = new Map();
  const serve = (ref) => {
    if (fetchError) throw new Error(`the fetch failed: ${fetchError}`);
    let tree;
    try { tree = git(root, ['ls-tree', '-r', '-z', `${LOCAL}${ref.slice('refs/'.length)}^{tree}`]); } catch { throw new Error('the fetch did not bring it'); }
    const blobs = tree.split('\0').filter(Boolean).map((e) => {
      const [meta, p] = e.split('\t');
      const [, type, blob] = meta.split(' ');
      return { type, blob, path: p };
    }).filter((e) => e.type === 'blob');
    const wanted = [...new Set(blobs.map((b) => b.blob).filter((b) => !texts.has(b)))];
    if (wanted.length) for (const [blob, t] of readBatch(git(root, ['cat-file', '--batch'], `${wanted.join('\n')}\n`))) texts.set(blob, t);
    return blobs.map((b) => ({ path: b.path, blob: b.blob, texts: texts.get(b.blob) ?? null }));
  };
  return { refs, serve };
}

// ---------- history ----------

export const SHALLOW = 'the checkout is shallow, so its history cannot be read: check it out with fetch-depth: 0';

// What history is: HEAD, the remote branches, the tags and the branches and tags remoteRefs
// fetched. Never --all, so a local-only branch in a shared clone, never served, is not read as
// history; and never a pull request ref, which anyone may open and neither a change nor the owner
// can remove, so its tip is read as a ref finding that fails nothing.
// --ignore-missing lets a repository with no commit yet, whose HEAD names nothing, read no history.
const SERVED_HISTORY = ['--ignore-missing', 'HEAD', '--remotes', '--tags', `--glob=${LOCAL}heads/*`, `--glob=${LOCAL}tags/*`];

// Every distinct blob reachable from SERVED_HISTORY (git rev-list --objects), read through
// readBatch as a served ref's tip is: [{ blob, path, texts }], texts null for a blob git could not
// give. So text added only in a merge's resolution, which git log -p leaves out, is read, and so is
// a blob held as UTF-16 or other bytes. Each blob is named by the first path it was reached at.
// Throws SHALLOW on a shallow clone, whose history is cut.
export function readHistory(root) {
  if (git(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true') throw new Error(SHALLOW);
  const at = new Map();
  for (const line of git(root, ['rev-list', ...SERVED_HISTORY, '--objects', '--filter=object:type=blob']).split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0 && !at.has(line.slice(0, space))) at.set(line.slice(0, space), line.slice(space + 1));
  }
  // The filter keeps an annotated tag's own object, named by its tag; a tag message is not a file.
  const types = git(root, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], `${[...at.keys()].join('\n')}\n`).toString().split('\n');
  for (const t of types) { const [id, type] = t.split(' '); if (type && type !== 'blob') at.delete(id); }
  if (!at.size) return [];
  const texts = readBatch(git(root, ['cat-file', '--batch'], `${[...at.keys()].join('\n')}\n`));
  return [...at].map(([blob, p]) => ({ blob, path: p, texts: texts.get(blob) ?? null }));
}

// The commit that brought a blob: the oldest one whose diff against a parent adds it, merges read
// against each parent (git log -m --find-object over SERVED_HISTORY), or null when none does.
export function commitOf(root, blob) {
  return git(root, ['log', ...SERVED_HISTORY, '-m', '--reverse', `--find-object=${blob}`, '--diff-filter=AMRC', '--format=%H']).split('\n').find(Boolean) ?? null;
}

// ---------- the reading ----------

// The one notice a run records: its counts, and what it could not read when there is any.
// refs is null when the remote could not be listed at all, and undefined when no remote was named.
// history is undefined when it was not asked for, and then the notice says nothing of it.
export function notice({ files, fresh, known, refs, history }) {
  const head = files.read.length
    ? `files: ${files.read.length} read, ${fresh.length} new findings, ${known.length} known`
    : `files: read nothing, ${fresh.length} new findings, ${known.length} known`;
  const past = history === undefined ? ''
    : history.error ? '; history: unknown, it could not be read'
      : `; history: ${history.blobs} blobs read, ${history.fresh.length} new findings, ${history.known.length} known${history.unread ? `, ${history.unread} blobs not read` : ''}`;
  if (refs === undefined) return `${head}; refs: not read, no remote was named${files.unread.length ? `; not read: ${files.unread.length} files` : ''}${past}`;
  if (refs === null) return `${head}; refs: unknown, the remote could not be listed; not read: ${files.unread.length} files${past}`;
  const read = refs.filter((r) => r.state === 'read');
  const onPulls = read.filter((r) => r.ref.startsWith('refs/pull/')).reduce((n, r) => n + r.findings, 0);
  const onBranches = read.filter((r) => !r.ref.startsWith('refs/pull/')).reduce((n, r) => n + r.findings, 0);
  const unknown = refs.length - read.length;
  const tail = files.unread.length || unknown ? `; not read: ${files.unread.length} files, ${unknown} refs` : '';
  return `${head}; refs: ${read.length} read, ${onBranches} findings on branches and tags, ${onPulls} on pull request refs${tail}${past}`;
}

// The one escape for printed text: a workflow command's message, and any line holding what a
// repository names. The runner takes a line as a command when it starts with :: once leading white
// space is trimmed (more than JS's \s holds, U+0085 among them) or holds ##[ anywhere, and undoes
// %25, %0D and %0A; so %, CR and LF are escaped as it undoes them, and every :: and ##[ is broken
// with an escape it never undoes, so no path or message can start a command of its own.
export const data = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/::/g, '%3A%3A').replace(/##\[/g, '##%5B');
const prop = (s) => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
const said = (f) => (f.hash ? `${WHAT[f.kind]} (one-way hash ${f.hash})` : WHAT[f.kind]);

// What a run prints and exits with: { code, lines }. main prints these lines and returns this code,
// and nothing else decides it. A new finding in the files or their names, a file it could not
// open, or a run that read no file at all exits 1; findings on refs and refs it could not read are
// named and counted but refuse nothing. A new history finding, a blob it could not read or a
// history it could not read at all exits 1 too, since the history ships with every clone. Every
// path and ref is printed through hide, so a private name in it is not repeated, and escaped as a
// workflow command's message, so a name holding a line break cannot start a command of its own in
// the log.
export function verdict({ files, fresh, known, refs, history, hide = (p) => p }) {
  const lines = [];
  const where = (f) => (f.in === 'name' ? `${data(hide(f.path))} (file or folder name)` : `${data(hide(f.path))}:${f.line}`);
  for (const f of fresh) {
    const shown = hide(f.path);
    const at = f.in === 'name' || shown !== f.path ? '' : `file=${prop(f.path)},line=${f.line},`;
    const what = f.in === 'name' ? `${shown}: ${said(f)} in its file or folder name` : shown !== f.path ? `${shown}:${f.line}: ${said(f)}` : said(f);
    lines.push(`::error ${at}title=Leak finding::${data(`${what}, not in known.json`)}`);
  }
  for (const f of known) lines.push(`known: ${where(f)} ${said(f)}`);
  for (const f of files.read) if (f.bytes) lines.push(`read as bytes: ${data(hide(f.path))} (not UTF-8 text; matched as UTF-8, Latin-1 and UTF-16)`);
  for (const u of files.unread) lines.push(`could not read ${data(hide(u.path))}: ${data(hide(u.why))}`);
  if (!files.read.length) lines.push('read nothing: no tracked file was read, so this run cannot say the files are clean');
  for (const r of refs ?? []) {
    const ref = data(hide(r.ref));
    if (r.state !== 'read') {
      for (const f of r.named ?? []) lines.push(`${ref}: ref name ${said(f)}`);
      lines.push(`could not read ${ref}: ${data(hide(r.why))}`);
      continue;
    }
    for (const f of r.found) lines.push(`${ref}: ${f.in === 'ref name' ? 'ref name' : where(f)} ${said(f)}`);
  }
  if (history?.error) lines.push(`::error title=Leak check::${data(`could not read the history: ${history.error}`)}`);
  for (const f of history?.fresh ?? []) lines.push(`::error title=Leak finding::${data(`history: commit ${f.commit || 'unknown'}, ${where(f)}: ${said(f)}, not in known.json`)}`);
  for (const f of history?.known ?? []) lines.push(`known in history: commit ${f.commit}, ${where(f)} ${said(f)}`);
  lines.push(`::notice title=Leak check::${data(notice({ files, fresh, known, refs, history }))}`);
  const past = history !== undefined && (history.error || history.fresh.length || history.unread);
  return { code: fresh.length || files.unread.length || !files.read.length || past ? 1 : 0, lines };
}

// The run itself. It prints nothing: each line goes to say(line, toError), and once the list is
// read setHide gives the matcher's hide. main prints every line through that hide, at one exit.
async function run(argv, say, setHide) {
  const args = [...argv];
  const opt = { root: process.cwd(), owner: 'dazzer-io', repository: '' };
  const paths = [];
  while (args.length) {
    const a = args.shift();
    if (['--hashes', '--known', '--repository', '--owner', '--root', '--refs'].includes(a)) opt[a.slice(2)] = args.shift();
    else if (a === '--history') opt.history = true;
    else paths.push(a);
  }
  let list;
  try { list = loadList(opt.hashes ?? '(no --hashes given)', process.env.LEAK_CHECK_KEY); } catch (e) { say(data(e.message), true); return 1; }
  setHide(matcher(list, { owner: opt.owner }).hide);
  let known = { roles: [], findings: [] };
  try { if (opt.known !== undefined) known = loadKnown(opt.known); } catch (e) { say(data(e.message), true); return 1; }

  let tracked = paths;
  if (!tracked.length) {
    try { tracked = git(opt.root, ['ls-files', '-z']).split('\0').filter(Boolean); } catch { say('could not list the files git tracks under the folder --root names (git ls-files failed)', true); return 1; }
  }
  const match = matcher(list, { roles: known.roles, owner: opt.owner });
  const files = readFiles(opt.root, tracked);
  const findings = [
    ...files.read.flatMap((f) => matchTexts(match, f.texts, f.path)),
    ...tracked.flatMap((p) => match.names(p)),
  ];
  const split = classify(findings, known, opt.repository);

  let refs;
  if (opt.refs !== undefined) {
    try {
      const remote = remoteRefs(opt.root, opt.refs);
      refs = await readRefs(remote.refs, remote.serve, match);
    } catch (e) {
      // git's own message often repeats the remote's address, so only that it failed is said.
      say(`::warning title=Leak check not read::${data(`could not read the refs of the remote --refs names (${e.code ?? 'git failed'})`)}`);
      say(data(`could not read the refs of the remote --refs names (${e.code ?? 'git failed'})`));
      refs = null;
    }
  }

  // History is read after the refs are fetched, so it holds the branches and tags the remote serves.
  let history;
  if (opt.history) {
    try {
      const blobs = readHistory(opt.root);
      const found = [];
      for (const b of blobs) {
        if (!b.texts) continue;
        const hits = [
          ...matchTexts(match, b.texts, b.path),
          ...matchTexts((t, p) => personal(t, p, { known, repository: opt.repository }), b.texts, b.path),
          ...match.names(b.path),
        ];
        if (hits.length) { const commit = commitOf(opt.root, b.blob); found.push(...hits.map((h) => ({ ...h, commit }))); }
      }
      history = { blobs: blobs.length, unread: blobs.filter((b) => !b.texts).length, ...classifyHistory(found.map((f) => ({ ...f, commit: f.commit ?? '' })), known, opt.repository, match.hide) };
    } catch (e) {
      history = { error: e.message === SHALLOW ? SHALLOW : 'git failed', fresh: [], known: [] };
    }
  }

  const { code, lines } = verdict({ files, fresh: split.fresh, known: split.known, refs, history, hide: match.hide });
  for (const line of lines) say(line);
  return code;
}

// The one exit point: every line the run says is printed through hide (and through the
// arguments' and the key's own removal), so no message can print a private name the list holds,
// however it was built. A run that throws is said as having stopped, without its message.
async function main(argv) {
  const out = [];
  let hide = (s) => s;
  const given = argv.filter((a, i) => i > 0 && ['--hashes', '--known', '--root', '--refs'].includes(argv[i - 1]) && a.length >= 8);
  // The key is never printed either, whatever message might come to hold it.
  if (process.env.LEAK_CHECK_KEY?.length >= 8) given.push(process.env.LEAK_CHECK_KEY);
  const scrub = (line) => given.reduce((l, a) => l.split(a).join('<argument>'), hide(line));
  let code;
  try {
    code = await run(argv, (line, toError = false) => out.push([line, toError]), (h) => { hide = h; });
  } catch (e) {
    out.push([`the leak check stopped on an unexpected error (${e?.name ?? 'error'})`, true]);
    code = 1;
  }
  for (const [line, toError] of out) (toError ? process.stderr : process.stdout).write(`${scrub(line)}\n`);
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
