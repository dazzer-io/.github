// The list of what the leak check looks for, held as keyed one-way hashes only. These repositories
// are public, so the list cannot hold a plain name: each entry is the HMAC-SHA256, under the
// organisation's key (the secret LEAK_CHECK_KEY), of a name, normalised, lower-cased and trimmed,
// written as 64 lower-case hex characters, beside keyCheck, the HMAC under the key of a fixed phrase,
// so a list read under a wrong key stops red rather than missing every name. Without the key nobody can confirm a guessed name from
// the list, so a list read with no key, or one carrying a salt (an older list anyone can check by
// hashing a guess with the salt beside it), stops the scanner red saying "no key". A list that is
// missing, unreadable, empty or holds any other entry stops the scanner red too: a check that read
// nothing must never read as clean. The refusal names the entry by its place (repositories[1]),
// never by what it holds, so a plain name put there by mistake is not repeated in a public run's
// output.
//
// What each list holds: repositories, the names of private repositories; people, full names of
// private people, as words separated by one space; addresses, whole email addresses or the part
// after the @ (a domain), so every address at that domain is a finding unless it is a role address.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const REFUSAL = 'no one-way hash list';
export const NO_KEY = 'no key';
export const KINDS = ['repositories', 'people', 'addresses'];
const HASH = /^[0-9a-f]{64}$/;

// Text as it is matched and hashed: format characters (zero-width joiner and space, soft hyphen,
// direction marks, every Unicode Cf) removed and NFKC applied, so a name split by an invisible
// character or written in fullwidth or decomposed letters reads as the name.
export const normalise = (s) => String(s).replace(/\p{Cf}/gu, '').normalize('NFKC').replace(/\p{Cf}/gu, '');

// The second reading of the same text: each format character turned into a space instead, since a
// zero-width space or word joiner may stand where a space did. Text is matched in both readings;
// a name is hashed only as normalise leaves it, so an ASCII name's hash never changes.
export const spaced = (s) => String(s).replace(/\p{Cf}/gu, ' ').normalize('NFKC').replace(/\p{Cf}/gu, ' ');

const refuse = (why) => { throw new Error(`${REFUSAL}: ${why}`); };
// A key is used exactly as given, never trimmed: a stray space or line break (a secret pasted with
// its newline) would make every hash differ from the list's, so it is refused here, for the maker
// and the scanner alike, rather than trimmed in one and not the other.
const checkKey = (key) => {
  if (typeof key !== 'string' || !key) refuse(`${NO_KEY}: the list is keyed, and LEAK_CHECK_KEY is empty, so it cannot be read`);
  if (key !== key.trim()) refuse(`${NO_KEY}: the key begins or ends with a space or a line break; set it again without one`);
};

// The one-way hash of a name, as the list holds it: HMAC-SHA256 under the key, of the name
// normalised, trimmed and lower-cased. Throws, saying NO_KEY, with no key.
export const oneWay = (name, key) => {
  checkKey(key);
  return createHmac('sha256', key).update(normalise(name).trim().toLowerCase()).digest('hex');
};

// The list's keyCheck: HMAC-SHA256 under the key of a fixed public phrase. A wrong key would hash
// every name to something the list does not hold and read clean; the check makes it refuse instead.
const KEY_CHECK_PHRASE = 'leak-check: this list was made under this key';
export const keyCheck = (key) => {
  checkKey(key);
  return createHmac('sha256', key).update(KEY_CHECK_PHRASE).digest('hex');
};

// Reads the list at `file`, keyed under `key`: { key, repositories, people, addresses, all }, each
// kind a Set of its hashes and `all` every hash; throws, saying REFUSAL, otherwise. A refusal never
// repeats the file's path, the key or anything the file holds: it names an entry by its place.
export function loadList(file, key) {
  checkKey(key);
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (e) { refuse(`could not read the hash list (${e.code ?? 'unreadable'})`); }
  let list;
  try { list = JSON.parse(raw); } catch { refuse('the hash list is not JSON'); }
  if (list === null || typeof list !== 'object' || Array.isArray(list)) refuse(`the hash list is not an object holding ${KINDS.join(', ')}`);
  const bad = [];
  const out = { key, all: new Set() };
  for (const kind of KINDS) out[kind] = new Set();
  let lists = 0;
  if (!('keyCheck' in list)) bad.push('it carries no keyCheck, so a wrong key would read it clean; make it again');
  else if (typeof list.keyCheck !== 'string' || !HASH.test(list.keyCheck)) bad.push('its keyCheck is not a 64-character hex hash');
  for (const [at, [kind, entries]] of Object.entries(list).entries()) {
    if (kind === 'keyCheck') continue;
    if (kind === 'salt') { bad.push(`it carries a salt, so it was made with ${NO_KEY} and anyone can check a guess against it; make it again keyed`); continue; }
    if (!KINDS.includes(kind)) { bad.push(`list ${at + 1} is named outside ${KINDS.join(', ')}`); continue; }
    if (!Array.isArray(entries)) { bad.push(`${kind} is not a list`); continue; }
    lists += 1;
    entries.forEach((e, i) => {
      if (typeof e === 'string' && HASH.test(e)) { out[kind].add(e); out.all.add(e); }
      else bad.push(`${kind}[${i}] is not a 64-character hex hash`);
    });
  }
  if (bad.length) refuse(`the hash list: ${bad.join('; ')}`);
  if (list.keyCheck !== keyCheck(key)) refuse('the key does not match the list: it was made under another key, so every name would miss');
  if (!lists) refuse(`the hash list holds none of ${KINDS.join(', ')}`);
  if (!out.all.size) refuse('the hash list holds no hashes');
  return out;
}

// Reads the list at `file`, keyed under `key`, and returns every hash in it as one Set; throws,
// saying REFUSAL, otherwise.
export const loadHashes = (file, key) => loadList(file, key).all;
