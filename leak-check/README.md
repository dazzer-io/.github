# Leak check

A composite action for the organisation's public repositories. It refuses a change that adds a
private name to a tracked file or to a file or folder name, and a repository whose history holds a
private name or a person's data.

## What it reads

- The file contents of every file git tracks in the checkout.
- The file and folder names of every tracked path: the whole path and each segment of it.
- The ref names of every branch, tag and pull request ref the remote serves (`git ls-remote`).
- The ref trees: the tip of each of those refs, fetched under `refs/leak-check/`, file contents
  and file and folder names alike. A complete checkout is fetched whole, so it stays complete; only
  a checkout already shallow is fetched one commit deep.
- The history, read by default (the `history` input is `true` unless set `false`): every blob
  reachable from what the remote serves, read after the refs are fetched: `HEAD`, the remote
  branches (`refs/remotes/`), the tags and the branches and tags fetched under
  `refs/leak-check/`. It never reads `git rev-list --all`, so a branch that exists only in the
  local clone, never served, is not read as history. Nor does it read a pull request ref's history:
  anyone may open a pull request, and neither a change nor the owner can remove what it holds, so
  a pull request ref is read at its tip alone, as a ref finding that fails nothing. Each blob is read once, as a ref's tip is
  read, so text added only in a merge's resolution, which `git log -p` leaves out, is read, and so
  is a blob held as UTF-16 or other bytes. There it matches the list and also looks, with no list,
  for a member-id field (a key ending `member_id` or `MemberId` holding a whole number, in JSON,
  YAML, JavaScript or SQL), an email address and a phone number. An address at a reserved domain
  (`example.com`, `example.org`, `example.net`, `.example`, `.invalid`, `.test`, `.localhost`), a
  GitHub no-reply address or a role address `known.json` lists is not a finding. The history needs
  the whole of it: since it is read by default, every caller checks out with `fetch-depth: 0`, and
  a shallow one stops the step red saying so. A caller whose checkout is shallow passes
  `history: false`.

Before matching, text is normalised: NFKC is applied, and format characters (zero-width joiner and
space, word joiner, soft hyphen, direction marks and the rest of Unicode's Cf) are read twice, once
removed and once as spaces. So a name split by an invisible character, separated only by a
zero-width space, or written in fullwidth or decomposed letters is still found.

## What it does not read

Commit messages, author names and emails, tag messages, pull request titles and bodies, and Git
LFS content (it reads the LFS pointer file, not the object). A private name in any of these is not
found by this check.

The limit: a name is found only when it is on the organisation's keyed people list. A real person's
name not on it, with no member-id field, address or phone number beside it, passes, since no check
can tell from the text whether a person is real. Another pull request's commits are read at its
head alone, since a pull request ref's history is not read; a run on a pull request reads that pull
request's own commits through `HEAD`. On a shallow checkout, read with `history: false`, a pull
request's own commits are read at its head alone too, since the refs the remote serves are then
fetched one commit deep.

## What it looks for

The list beside this file, `hashes.json`, holds keyed one-way hashes only: the HMAC-SHA256 of a
name, normalised, lower-cased and trimmed, under the organisation's key, kept as the organisation
secret `LEAK_CHECK_KEY`. Beside the hashes it holds `keyCheck`, the HMAC under the same key of a
fixed public phrase. A list that is missing, empty, holds anything but 64-character hex hashes or
carries no `keyCheck` stops the check red, and so does a list read with no key or one carrying a
salt, saying "no key". A list read under a wrong key stops red saying "the key does not match the
list", never reading clean while every name misses. The key is used exactly as given, never
trimmed: a key that begins or ends with a space or a line break is refused, by the maker and the
scanner alike.

The list is public, but it cannot be checked without the key: hashing a guessed name gives nothing
to look for in the list unless the guess is hashed under the key. The salted lists in history stay
readable: an older commit's `hashes.json` carries its salt beside its hashes, so a name it held can
still be confirmed from that commit by someone who guesses it.

- `repositories`: a private repository, matched as `<owner>/<name>`, or alone when its name holds
  a hyphen. A one-word name is matched only beside its owner, so an ordinary word is never a finding.
- `people`: a private person's full name, matched as two or three words in a row, in any case,
  across a line break and as a possessive.
- `addresses`: an email address, matched whole or by its domain, and a listed domain wherever it
  stands as a hostname: in a URL, bare, or as the parent of a subdomain. The role addresses in
  `known.json` are never findings.

## What it decides

- A finding in the tracked files or in their file and folder names that `known.json` does not
  accept fails the step, with an error titled "Leak finding" on its file and line, or saying it is
  in the file or folder name.
- A run that read no tracked file fails the step, saying it read nothing.
- A finding in the history that `known.json` does not accept by commit and path fails the step,
  with an error naming the commit that brought it (`git log -m --find-object` over the same served
  refs, run only for a finding), its path and line; a blob git could not give, or a history it could not read, fails it
  too. A finding in the history cannot be removed by a change: rewriting the history is the owner's
  decision.
- Findings on branches, tags and pull request refs, in their names or their trees, fail nothing,
  since a change cannot remove them. They are listed in the log by ref, file and line, and counted
  apart.
- A tracked file that is not UTF-8 text (UTF-16, a stray Windows-1252 byte, a NUL, an image) is
  read as bytes, matched as UTF-8, Latin-1 and UTF-16, and named in the log; a binary holding no
  name passes. A tracked file that cannot be opened is named, counted as not read, and fails the
  step. Paths and refs in the log are escaped, so a file name cannot start a command. A ref the fetch
  did not bring, or holding a file git could not give the text of, is named and counted as not read. A remote that cannot be listed makes the refs unknown.
- Nothing it prints repeats a name it found: a finding is told by file, line, kind and the one-way
  hash it matched, and a path or ref name holding a private name is printed with that segment
  `[hidden]`. Every line it prints passes through that hiding at one exit point, and no message
  repeats the `--hashes`, `--known`, `--root` or `--refs` argument. git's own error text is printed
  in one place only: a ref the fetch failed to bring is named with the last line of git's error,
  and that line passes through the same hiding. A remote that cannot be listed is said without
  git's text.

Each run records one notice titled "Leak check":

    files: N read, F new findings, K known; refs: R read, G findings on branches and tags, P on pull request refs

followed by `; not read: U files, X refs` when anything was not read, and, when the history was
read, `; history: B blobs read, H new findings, J known`. A run that read no file says
`files: read nothing`, and a run given no remote says `refs: not read, no remote was named`.

## Accepting a finding

Add it to `findings` in `known.json` with the repository, path, kind and hash the error names:

    { "repository": "<owner>/<name>", "path": "docs/notes.md", "kind": "repositories", "hash": "<64 hex>" }

An entry with no `repository` is accepted in every repository. A finding in a file or folder name
is accepted only by an entry carrying `"in": "name"`. The same name in another file is a new
finding. A member-id field, address or phone number carries no hash; its entry names the path and
kind (`member-ids`, `emails` or `phones`). A finding in the history is accepted by an entry naming
its commit and path, and its kind and hash when it should accept no other:

    { "repository": "<owner>/<name>", "commit": "<7 to 40 hex>", "path": "data/old.json" }

When the path itself holds a private name, write it as the error prints it, with that segment as
`[hidden]`, so the entry never repeats the name:

    { "repository": "<owner>/<name>", "commit": "<7 to 40 hex>", "path": "plugins/[hidden]/old.json", "kind": "emails" }

## Using it

The calling job checks the repository out, grants `contents: read` and hands the key as the `key`
input; the action adds no grant. The key must be set twice in the repository or organisation
settings: as an Actions secret and as a Dependabot secret, since a pull request Dependabot opens is
handed only Dependabot secrets. GitHub hands no secret to a pull request from a fork, so there the
key is empty and the step stops red by design, saying "no key" and why, until a maintainer runs the
check again from a branch of the repository.

    permissions: {}
    jobs:
      leak-check:
        runs-on: ubuntu-latest
        permissions:
          contents: read
        steps:
          - uses: actions/checkout@<full commit> # pinned
            with:
              persist-credentials: false
              fetch-depth: 0
          - uses: dazzer-io/.github/leak-check@<full commit>
            with:
              key: ${{ secrets.LEAK_CHECK_KEY }}

The checkout step sets `fetch-depth: 0`, so the history is whole. A caller that checks out
shallow passes `history: false`, or the step stops red.

Inputs: `key` (required), `hashes` and `known` (paths, empty for the files beside the action),
`remote` (default `origin`), `path` (the checkout, empty for the workspace) and `history` (default
`true`; `false` reads the files and refs alone).

From a terminal, with the key in the environment:

    LEAK_CHECK_KEY=<the key> node leak-check/scan.mjs --hashes leak-check/hashes.json \
      --known leak-check/known.json --repository <owner>/<name> --refs origin --history

## Making the list

`make-hashes.mjs` writes the list from the organisation's private and internal repositories, read
with your own `gh` sign-in, and a names file kept outside every repository, holding the key (the
same value as `LEAK_CHECK_KEY`, at least 32 characters), the people and the addresses:

    { "key": "<the key>", "people": ["..."], "addresses": ["..."] }

    node leak-check/make-hashes.mjs --names <names.json> --out leak-check/hashes.json
    node leak-check/make-hashes.mjs --check --hashes leak-check/hashes.json --names <names.json>

The list it writes carries `keyCheck`, so a list made under one key and read under another stops
red.
