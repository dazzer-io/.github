# Tie count

A composite action that refuses a change adding a new line tied to one cloud: Google, Amazon or
Azure. It is written once, here, for every repository it judges, and needs nothing in the calling
repository: no ledger, no list, no setting.

## What it decides

It reads every file git tracks at two commits of the calling repository: the change's head, and
the commit where the head meets the branch it targets (`git merge-base`). Reading the meeting point
rather than the target's tip means a line the target took in or out after the change began is never
called the change's own.

For each cloud, and for crossed lines (below), it counts the lines at both commits. A count that
rose fails the step, printing `refused: a new tie to one cloud: <cloud> rose from <n> to <m>` and
then each new line by file, line number, the part of the word list it matched and its text. A new
line is one the base does not hold in the same file with the same text, so a line that only moved
within its file is not new. A count that held or fell passes.

Both commits are counted with one policy: the `table.json` and `folders.json` handed in, which for
a caller are the copies beside this action at the commit it pinned. A change never brings its own
word list or map to its own judging, and a wider word list counts the same new words at both
commits, so widening it never turns unchanged code red.

Exit 0 is passed or skipped, 1 is refused, and 2 is not read: a reading that could not be taken
(a base that cannot be fetched, a commit git does not hold), never a count of zero.

## What counts

- **A line holding one cloud's words** (`table.json`) counts once for that cloud; a line naming two
  clouds counts for both. Every group of the word list is read.
- **A cloud's command run as a process's program** counts on the line that names it: `aws` or `az`
  quoted as the first argument of `spawn`, `spawnSync`, `execFile`, `execFileSync`, `execa`,
  `execaSync`, `execvp`, `execlp` or `create_subprocess_exec` (or the first of a list handed to
  one), or the first of a list or tuple handed to Python's `run`, `call`, `check_call`,
  `check_output` or `Popen`, across line breaks and comments, by a path to it (`/usr/local/bin/aws`)
  or its Windows launcher (`az.cmd`) too. A quoted `aws` or `az` anywhere else, a list of cloud names
  or a comparison, is no command. `gcloud`, `gsutil` and a quoted `bq` count wherever they stand.
- **Not read:** binaries, prose (`*.md`), `docs/`, tests (`test/`, `tests/`, `__tests__/`,
  `*.test.*`, Python's `test_*.py`, `test-utils/`), `fixtures/`, lock files (`pnpm-lock.yaml`,
  `package-lock.json`, `yarn.lock`, `.terraform.lock.hcl`) and every `*.ledger` file.
- **Comments** do not count, read by each kind of file's own marks: `//`, and a line in a block
  comment (`*`) or opening one (`/*`) with only more comments after its close, in scripts and JSON, `--` in SQL, `#` in YAML, shell, OpenTofu, Python, env files
  and Dockerfiles.
- **Not ties:** Google's general API host (`www.googleapis.com`, which Calendar and the other
  Workspace APIs share), Amazon's `AWS_*` setting names and Amazon's region names, which local
  stand-ins of its storage protocol use too.

## A cloud's own folder

`folders.json` names, for each judged repository, the folders where one cloud's setup lives on
purpose. A line there does not count for any cloud; another cloud's words there count as
**crossed**. A folder stands apart only while it is a real boundary:

- **Setup folders**, such as `clouds/<cloud>/`, take their cloud from the folder's name through the
  map's `names` (`gcp` is Google, `s3` is Amazon). A folder whose name no entry holds is no cloud's,
  so everything in it counts. A setup folder that any program outside it imports counts in full.
- **Plug families**, a folder holding one plug per provider (`<family>/adapters/gcp/` beside
  `<family>/adapters/<other>/`), are named with their shared wrappers. A cloud's plug stands apart
  only while a sibling plug beside it holds a test file, and only while nothing outside it but the
  family's wrappers imports it: a caller reaching the plug around its wrapper makes the whole plug
  count.
- **Imports are read** in JavaScript and TypeScript (`import … from`, `import '…'`, `import(…)`,
  `export … from`, `require(…)`) and in Python (`from … import …`, relative dots included, `import …`,
  `importlib.import_module(…)`, `__import__(…)`), across line breaks, a backslash's continuation and
  the comments between an import's words. A whole comment line is not read, so an import written
  only in a comment reaches nothing. A Python `from a import b` reaches both `a` and `a.b`.
- **Named exceptions** are lines a guard keeps on purpose, a list of words it looks for in order to
  refuse them. Each is quoted whole; a line reading exactly so does not count, and any edit to it,
  a word added included, makes it count again. An exception the commit no longer holds is noted.

The map lives here, beside the action, and never in a calling repository, so a change cannot
exempt itself. A repository the map does not name is skipped with a line naming it, until its
folders are mapped here.

## Using it

```yaml
permissions:
  contents: read
steps:
  - uses: actions/checkout@<full commit id>
    with:
      persist-credentials: false
  - uses: dazzer-io/.github/tie-count@<full commit id>
```

On a pull request the base defaults to `github.event.pull_request.base.sha`, and in a merge queue
to `github.event.merge_group.base_sha`; on any other event there is no base and the count is
skipped. The checkout may be one commit deep. The step fetches the base and the history to the
meeting point itself, deeper each round, with the job's own token (`inputs.token`, by default
`github.token`, which needs `contents: read`). The token travels in that one fetch's environment
alone, so the checkout keeps no credential.

| Input | Default | What it is |
| --- | --- | --- |
| `base` | the pull request's or merge group's base commit | the branch or commit the change targets |
| `path` | the workspace | the checkout to read |
| `table` | `table.json` beside the action | the word list to count with |
| `folders` | `folders.json` beside the action | the judged repositories' folders and exceptions |
| `token` | `github.token` | the token the base is fetched with |

A repository that runs this action from its own tree hands in `table` and `folders` as its base
commit holds them, so a change cannot weaken the guard that judges it.

## What GitHub and pnpm do that this leans on

- **A composite action's step can call another action, pinned by its full commit.** GitHub's
  metadata reference for `runs.steps[*].uses` says a composite step selects an action to run, from
  the same repository, a public repository or a subdirectory of one, at a branch, ref or SHA, and
  that the commit SHA is the safest for stability and security
  ([metadata syntax, runs.steps uses](https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax#runsstepsuses)).
  So a shared check reaches this folder as `dazzer-io/.github/tie-count@<full commit id>`.
- **A private repository's action is reached only by the organisation's private repositories.**
  GitHub's page on sharing with an organisation grants access to "other private repositories in the
  organization" from the private repository's Actions settings
  ([share with your organization](https://docs.github.com/en/actions/how-tos/reuse-automations/share-with-your-organization)).
  A public repository is not among them, which is why the guard lives in this public repository:
  every judged repository, public or private, can call it.
- **Whether a pin is on this repository's main can be asked without a clone.** The compare endpoint
  compares two commits as `git log BASE..HEAD` would and answers with their `merge_base_commit`; for
  a public repository it needs no authentication
  ([compare two commits](https://docs.github.com/en/rest/commits/commits#compare-two-commits)). A
  caller holding a pin can ask that its commit is on main, since a fork's commit can be fetched
  through the parent by its id.
- **A pinned commit's subfolder installs as a package, with no registry.** pnpm installs from a Git
  repository at a commit hash written after `#`
  ([package sources, Git repository](https://pnpm.io/package-sources#git-repository)), installs a
  subdirectory with the `path:` parameter
  ([Git subdirectory](https://pnpm.io/package-sources#install-from-a-subdirectory-of-a-git-repository)),
  and combines the two with `&`
  ([combining parameters](https://pnpm.io/package-sources#install-from-a-git-repository-combining-different-parameters)):
  `pnpm add github:dazzer-io/.github#<full commit id>&path:/tie-count`. Nothing is published.

## As a package

`package.json` makes this folder installable at a pinned commit. It exports the engine (`.`, with
`readTable`, `readTree`, `judge`, `meetingPoint`, `newLines`, `isUnread`, `commentMarksFor` and
`isCommentLine`) and the word list (`./table.json`).

The word list is in named groups, each for one cloud: Google's product words, Firebase sign-in,
Google's test machines, Google's regions, Amazon's product words, Amazon's tools, and Azure's
product words. `readTable(table, groups)` reads every group, or only the groups named, so one list
serves every reading and a selection names groups, never words. `selections.readiness` names the
groups a move-readiness reading of the product reads today. That reading's own private words (its
database's address and its migration rules) stay in the product's repository.

## What it cannot see

A word is matched as written: a cloud reached through a name built at run time, or through a library
no word names, is not counted, so the count is a floor. An import is read in JavaScript, TypeScript
and Python only, through the forms above: a path held in a variable, handed to anything else (a
loader of its own, `require.resolve`, Python's `runpy` or `importlib.util`), or written in another
language reaches a folder unseen. A relative path joined at run time is read by its fixed start, so
it reaches every folder that start could lead to; a bare one is read as written. A bare package path,
and a Python module named without dots, is read by the folder's last two segments, so it reaches
every folder ending alike. A cloud's command run with its program in a variable, through a shell
string the command word patterns do not name, or through a process call not listed above (Python's
`os.spawnlp`, `os.system` with a name built at run time, a call taking the program as a keyword) is
not counted.
