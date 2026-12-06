<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-dark.svg">
  <img src="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-light.svg" alt="Dazzer" height="48">
</picture>

# dazzer-io/.github

This repository is the public home of three things for Dazzer's GitHub organisation:

- **The organisation profile.** `profile/README.md` is the page shown at
  [github.com/dazzer-io](https://github.com/dazzer-io).
- **Community defaults.** `SECURITY.md`, `CONTRIBUTING.md`, the issue forms and the pull request
  template in `.github/` apply to every public dazzer-io repository that has no copy of its own.
- **The shared checks** that Dazzer's repositories run on every change, kept here once so no
  repository carries a copy of its own.

To report a security problem, follow [SECURITY.md](SECURITY.md); please do not open a public issue.

## The shared checks

| Check | Files | What it does |
|---|---|---|
| CodeQL | `.github/workflows/codeql.yml`, `codeql/` | GitHub's code scanning, called by each repository from a short caller file (below); its required check `CodeQL complete` also refuses a new serious finding. |
| Security scan | `.github/workflows/security-scan.yml`, `security-scan/` | Scans only what a change brings in: dependency advisories, leaked secrets, static analysis, and workflows that sign in to GitHub with a person's token. See [security-scan/README.md](security-scan/README.md). |
| Engineer review | `.github/workflows/engineer-review.yml`, `engineer-review/` | Sets the commit status `Engineer review`, pending until a person who may merge has recorded a review of the pull request's head commit. See [engineer-review/README.md](engineer-review/README.md). |
| Leak check | `leak-check/` | Refuses a change that adds a private name, held only as a one-way hash. See [leak-check/README.md](leak-check/README.md). |
| Checklist | `checklist/` | Reads a repository against the public repository checklist and prints `checklist: N of M`, failing on an item that is on and fails. An item is switched on, off or later, with its reason, in `checklist/items.json`. |
| Decide tests | `.github/workflows/decide-tests.yml`, `scripts/internal-names.mjs` | Runs the leak check, the internal-names read, the checklist and this repository's own tests on every pull request. The internal-names read refuses a file naming an internal phrase, or a comment of the workflow or the lint script naming an internal workflow or setting, each held in `scripts/internal-names.json` as a hash keyed like the leak check's list. |

Every workflow here grants its token nothing at the top (`permissions: {}`), each job names the
least it needs, and every action is pinned by its full commit id.

## Calling the shared CodeQL scan

A repository calls the scan from one short file of its own, `.github/workflows/codeql.yml`,
naming its languages and its triggers:

```yaml
name: CodeQL

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

# A newer push to a pull request cancels its older scan; each push to main is a group of one,
# so a scan of main is never cancelled.
concurrency:
  group: codeql-${{ github.event.pull_request.number || github.run_id }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  codeql:
    uses: dazzer-io/.github/.github/workflows/codeql.yml@main
    permissions:
      contents: read
      actions: read
      security-events: write
    with:
      languages: '["actions", "javascript-typescript"]'
```

- **At `@main`, nothing else.** The scan is read from this repository's main branch, never from
  the change being scanned.
- **The calling job grants exactly those three.** A called workflow's token is at most its
  caller's: `contents: read` to check out, `actions: read` so CodeQL can read the run's workflow
  on a private repository, and `security-events: write`, held only by the scan's upload job on
  GitHub's own `ubuntu-latest`.
- **No secrets.** The scan declares none and reads none: no `secrets:`, no `secrets: inherit`.
- **`languages`** is a JSON list in a string, of CodeQL's language names, scanned with build mode
  none and the `security-extended` suite. Only `actions`, `javascript-typescript` and `python` are
  taken, since their build mode none is known to run no build tool; any other language turns the
  run red.
- **Test files are left out.** Every file under a folder named `test`, `tests` or `__tests__`,
  every `*.test.*` and `*.spec.*` file, and every Python `test_*.py` is not scanned: test files are
  never shipped, yet each alert in one stood open as a finding someone had to answer. Production
  code is scanned with the same `security-extended` suite. The list lives in the shared workflow,
  handed to CodeQL inline, never in a configuration file of the scanned repository, so no change
  being scanned can edit it.
- **The scan machines.** `javascript-typescript` is analysed on the 8-core scan set (`SCAN_RUNNER_8`)
  and every other language on the 2-core set (`SCAN_RUNNER_2`); an empty setting falls through to
  the next, and both empty to GitHub's `ubuntu-latest`.
- **Every language or none.** The results are uploaded only when every language's analysis
  succeeded, so a partial scan never passes.
- **Require one check: `CodeQL complete`.** GitHub shows it as `codeql / CodeQL complete` for a
  calling job with the id `codeql` and no `name:`. It fails unless every analysis and the upload
  succeeded, whatever languages are named.
- **`CodeQL complete` also refuses a new serious finding,** on a pull request and on a merge-queue
  copy alike, where GitHub's own `CodeQL` result check is never posted. After the upload it runs
  `codeql/decide.mjs`, fetched from this repository at the workflow's own commit, which reads the
  open CodeQL alerts of the ref it judged (the pull request's merge ref, the queue's
  `gh-readonly-queue` ref, or the pushed branch) and of its base (the pull request's base branch,
  the queue's base, or the default branch). It fails, naming each alert's number, rule, file and
  line, on every alert of security severity high or critical, or of severity error, that is open on
  the judged ref and not on the base; an alert already open on the base, a warning and a medium or
  low finding pass. It fails closed, saying why, when the alerts cannot be read (an error answer,
  a body that is not a JSON list, a broken next link) or when no analysis is stored for either
  ref. It holds `contents: read` and `security-events: read`, within the caller's grant, and reads
  with the run's own token, never a person's. A finding is cleared by fixing it or by dismissing
  the alert on code scanning with a reason.
- **A caller that merges through a merge queue adds `merge_group`** to its triggers; without it
  the required check never reports on the queue's commit.

The header of `.github/workflows/codeql.yml` explains each choice in full, and
`test/codeql-shared.test.mjs` pins what the scan scans and what each of its jobs holds, and runs
`codeql/decide.mjs` against a stand-in code-scanning API.

## Running the tests

```
npm ci --ignore-scripts
node --test test/*.test.mjs
```

The tests read fixtures only: nothing reaches the network.

## Contributing and licence

Issues are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). The code here is released under the
[MIT License](LICENSE). The Dazzer name, logo and brand pictures are trademarks of Dazzer Ltd. and
are not licensed under MIT; you are welcome to use them to refer to the project, but not in a way
that suggests Dazzer endorses you or your work.
