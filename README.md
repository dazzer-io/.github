<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-dark.svg">
  <img src="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-light.svg" alt="Dazzer" height="48">
</picture>

# dazzer-io/.github

[![Decide tests](https://github.com/dazzer-io/.github/actions/workflows/decide-tests.yml/badge.svg)](https://github.com/dazzer-io/.github/actions/workflows/decide-tests.yml)

Your AI remembers you. Dazzer is how it knows what everyone else on your team decided.

This repository is the public home of three things for Dazzer's GitHub organisation:

- **The organisation profile.** `profile/README.md` is the page shown at
  [github.com/dazzer-io](https://github.com/dazzer-io).
- **Community defaults.** `SECURITY.md`, `CONTRIBUTING.md`, the issue forms and the pull request
  template in `.github/` apply to every public dazzer-io repository that has no copy of its own.
- **The shared checks** that Dazzer's repositories run on every change, kept here once so no
  repository carries a copy of its own.

To report a security problem, follow [SECURITY.md](SECURITY.md); please do not open a public issue.

## What the shared checks do

| Check | Files | What it does |
|---|---|---|
| CodeQL | `.github/workflows/codeql.yml`, `codeql/` | GitHub's code scanning, called by each repository from a short caller file (below); its required check `CodeQL complete` also refuses a new serious finding. |
| Security scan | `.github/workflows/security-scan.yml`, `security-scan/` | Scans only what a change brings in: dependency advisories, leaked secrets, static analysis, and workflows that sign in to GitHub with a person's token. See [security-scan/README.md](security-scan/README.md). |
| Engineer review | `.github/workflows/engineer-review.yml`, `engineer-review/` | Sets the commit status `Engineer review`, pending until a person who may merge has recorded a review of the pull request's head commit. See [engineer-review/README.md](engineer-review/README.md). |
| Leak check | `leak-check/` | Refuses a change that adds a private name, held only as a one-way hash. See [leak-check/README.md](leak-check/README.md). |
| Checklist | `checklist/` | Reads a repository against the public repository checklist and prints `checklist: N of M`, failing on an item that is on and fails. An item is switched on, off or later, with its reason, in `checklist/items.json`. A calling repository supplies `.github/checklist-inventory.json`, naming its test files, its runtime files with the runner of each, and any code files it holds out with why; the checklist reads its test runners' JUnit and LCOV reports against it, so every test file has to run and every runtime file has to be covered. An item that is on and cannot be read, for want of a report or a file, fails, saying why; the one unknown that fails nothing is a runtime file whose inventory entry sets `report` to null and names the runner that writes no coverage report. CL3, R8 and DA3 read every path, the README and `AGENTS.md` against the organisation's keyed list of internal phrases: a caller reads them with `mode: keyed` and `leak-check-key: ${{ secrets.LEAK_CHECK_KEY }}` in a job of its own that installs nothing and runs no test or script of the checked code, since any code in a job can read the secrets that job holds; without the key the keyed mode fails. The full mode, the default, is never handed the key (a `leak-check-key` handed to it fails, pointing at `mode: keyed` in its own job), and the caller hands it `keyed-result: ${{ needs.<keyed job>.result }}` and the keyed mode's `keyed-states` output, handed on as a keyed job output (`keyed-states: ${{ needs.<keyed job>.outputs.<name> }}`): it fails CL3, R8 and DA3 unless that result is `success`, and then prints and counts each as the keyed mode read it (a keyed `n/a` stays `n/a`), failing one whose state is missing or unreadable. It takes neither on the caller's word: it reads the calling workflow and job from the checkout (`GITHUB_WORKFLOW_REF` and `GITHUB_JOB`, which GitHub sets for every step) and fails all three unless that job's full checklist step hands `needs.<keyed job>.result` and `needs.<keyed job>.outputs.<name>` of a job it needs, whose output `<name>` is `${{ steps.<id>.outputs.keyed-states }}` of a checklist step run with `mode: keyed`; a value written literally, another job's result, or a workflow it cannot read fails them, saying the keyed wiring could not be read. So the caller's required check, waiting on the keyed job with `if: ${{ always() }}`, is never green on what no keyed run read. A `LEAK_CHECK_KEY` in the caller's env fails the full mode as the input does. |
| Scorecard gate | `.github/workflows/scorecard.yml`, `scorecard-gate/` | Runs OpenSSF Scorecard on every change to main and every branch protection change, uploads its results to code scanning, then fails only on the Security-Policy, Token-Permissions, Pinned-Dependencies and Dangerous-Workflow checks, read from Scorecard's JSON results, where a check Scorecard could not run reads unread and fails. |
| Decide tests | `.github/workflows/decide-tests.yml`, `scripts/internal-names.mjs` | On every pull request, runs the leak check, the internal-names read and the checklist's keyed read in a job of their own, the one job handed the key; then, in the required `decide-tests` job, which names no secret and fails unless that job passed, this repository's own tests with their reports and the full checklist. The internal-names read refuses a file naming an internal phrase, or a comment of the workflow or the lint script naming an internal workflow or setting, each held in `scripts/internal-names.json` as a hash keyed like the leak check's list. |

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
- **Merge-queue machines.** On a `merge_group` run, this scan and the shared security scan read
  the queue's settings first, `SCAN_QUEUE_RUNNER_8` and `SCAN_QUEUE_RUNNER_2`, naming machines
  that are never taken back mid-run, since a failed required check throws the change out of the
  queue. An empty queue setting falls through to today's machine, as above.
- **Every language or none.** The results are uploaded only when every language's analysis
  succeeded, so a partial scan never passes.
- **Each merged commit is analysed once.** The merge queue moves the default branch to exactly the
  commit its own run analysed, so on a push to the default branch a read-only job first runs
  `codeql/reuse.mjs`, fetched from this repository at the workflow's own commit. It names the
  queued run to reuse only when that run is of the caller's own CodeQL workflow, its event
  `merge_group`, its commit the pushed one, its conclusion success, it called this scan at the
  same commit as this run does, and every named language's results (`codeql-sarif-<language>`,
  kept 7 days) are there. Then the analysis is skipped and the upload sends that run's results
  under the pushed branch and commit, with the same category and matrix, so the stored analysis
  carries on. Anything else, an answer it cannot read included, names no run, and the full
  analysis runs. Pull request and merge-queue runs never reuse.
- **Require one check: `CodeQL complete`.** GitHub shows it as `codeql / CodeQL complete` for a
  calling job with the id `codeql` and no `name:`. It fails unless every analysis and the upload
  succeeded, or the analysis was skipped for a queued run the finder named and its upload
  succeeded, whatever languages are named; any other skip fails.
- **`CodeQL complete` also refuses a new serious finding,** on a pull request and on a merge-queue
  copy alike, where GitHub's own `CodeQL` result check is never posted. After the upload it runs
  `codeql/decide.mjs`, fetched from this repository at the workflow's own commit, which reads the
  open CodeQL alerts of the ref it judged (the pull request's merge ref, the queue's
  `gh-readonly-queue` ref, or the pushed branch) and of its base (the pull request's base branch,
  the queue's base, or the default branch; a base branch no scan was stored for, as under a
  pull request stacked on another branch, is replaced by the default branch, and a notice says
  so). It fails, naming each alert's number, rule, file and
  line, on every alert of security severity high or critical, or of severity error, that is open on
  the judged ref and not on the base; an alert already open on the base, a warning and a medium or
  low finding pass. It fails closed, saying why, when the alerts cannot be read (an error answer,
  a body that is not a JSON list, a broken next link) or when no analysis is stored for the judged
  ref, or for the base and the default branch both. It holds `contents: read` and `security-events: read`, within the caller's grant, and reads
  with the run's own token, never a person's. A finding is cleared by fixing it or by dismissing
  the alert on code scanning with a reason.
- **A caller that merges through a merge queue adds `merge_group`** to its triggers; without it
  the required check never reports on the queue's commit.

The header of `.github/workflows/codeql.yml` explains each choice in full, and
`test/codeql-shared.test.mjs` pins what the scan scans and what each of its jobs holds, and runs
`codeql/decide.mjs` against a stand-in code-scanning API; `test/codeql-reuse.test.mjs` runs
`codeql/reuse.mjs` against planted runs.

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
