# Run the check by itself

A law that nothing runs is checked only when somebody remembers it. `lawcheck guard` makes a git hook or a CI job run `lawcheck check`. It writes a file only where none is, and it never changes a hook or a job that is there.

```text
usage: lawcheck guard [commit | push | ci --law own|base|both [--on github|gitlab|azure]] [--json]
```

| Form | What it does |
|---|---|
| `lawcheck guard` | says what runs the check here, and writes nothing |
| `lawcheck guard commit` | runs the check before each commit |
| `lawcheck guard push` | runs the check before each push |
| `lawcheck guard ci --law both` | runs the check in CI on each pull request |

A commit hook and a CI job together cover most cases. A hook stops a breach before it is shared, and CI needs no setting in a clone.

## What guards the law now

Lawcheck counts a hook or a job as running the check only when it knows its shape:

- the hook, the lines or the job that `lawcheck guard` writes or prints, also as [the CI page](ci.md) shows them
- a git or husky hook of plain lines only, one of them `lawcheck check`, with or without `npx`, `pnpm exec` or `yarn`
- in CI, such a job with the triggers and settings of the printed one

A file in another shape that names `lawcheck` is `not known`, and `guard` and `doctor` show the line. It may well run the check, for instance through an npm script or inside a condition. Lawcheck cannot tell, so look at the line yourself. A file that never names `lawcheck` is `off`.

```text
$ lawcheck guard
```

```output
lawcheck: nothing runs lawcheck check by itself here

commit  off
push    off
ci      off

next: lawcheck guard commit, and lawcheck guard ci --law both  (lawcheck docs guard says what each one catches)
```

`lawcheck doctor` shows the same as its check `guard`, a note and never a failure, because something that Lawcheck cannot see may run the check.

## Before each commit or push

```text
$ lawcheck guard commit
```

```output
lawcheck: each commit now runs lawcheck check
wrote .githooks/pre-commit and .githooks/.gitattributes, and set git's core.hooksPath to .githooks in this clone

Each other clone runs lawcheck guard commit once, because git copies no hook setting.
undo: git config --local --unset core.hooksPath, and delete .githooks/pre-commit and .githooks/.gitattributes
next: git add .githooks/.gitattributes, git add --chmod=+x .githooks/pre-commit, then commit them
```

- The hook judges the branch and not the commit: everything since the base, as the files lie on disk. A breach three commits back stops the next commit too.
- The base is the one `.lawcheck/config.yaml` or `origin/HEAD` gives when you run the command, else `origin/` and the current branch. A repository without it judges a commit against its last commit, and before the first commit it judges every file.
- The push hook checks the same: the files of the working tree, not the commits that are pushed. While `origin` has no base branch yet, it judges every file, so old findings stop the first push.
- A hook never asks the reviewer, so it never pays for a model.
- A missing Lawcheck stops the commit. The hook has no line that skips the check.
- Git starts the hook with its own `sh` on Windows too. `.githooks/.gitattributes` keeps the line ends of the hook as LF.
- The hook starts Lawcheck as the `runner` setting says, else with `npx --no-install lawcheck` when a `package.json` names `lawcheck`, else as `lawcheck`.

`git clone` copies the committed `.githooks/` and not the setting that makes git read it. Run `lawcheck guard commit` once in each clone. It sets git and writes nothing. `lawcheck doctor` notes a clone that lacks the setting. In a project with npm, the script `"prepare": "git config core.hooksPath .githooks"` sets it after each `npm install`. Lawcheck does not write it, since `package.json` is not its file.

## When something is there already

`lawcheck guard commit` writes nothing where one of these is there. It exits 2 with [`hook-in-the-way`](codes.md#hook-in-the-way) and prints the lines to add:

| Found | What Lawcheck prints |
|---|---|
| `.husky/` | the lines for `.husky/pre-commit` |
| `lefthook.yml` and its other names | a `lawcheck` command for its `pre-commit` |
| `.pre-commit-config.yaml` | a `local` hook |
| `core.hooksPath` set for you or for the machine | the lines for that folder, which run only in a repository with a law |
| `core.hooksPath` of this repository with a hook in it | the lines for that file |
| any hook that git runs from `.git/hooks` | the lines for `.git/hooks/pre-commit` |

Add the lines before any line that exits. A hook or a tool that already runs the check gets no error: the command says that it runs.

## A job in CI

```text
$ lawcheck guard ci --law both
```

`--law` has no default, because [the law that judges a change](ci.md#the-law-that-judges-a-change) is your team's choice.

| `--law` | What it catches | What it misses |
|---|---|---|
| `own` | a breach of the law as the pull request leaves it | a pull request that loosens the law and breaks the old one |
| `base` | a breach of the law of the branch it goes into | a pull request that breaks a rule it adds |
| `both` | both of those | nothing of them, at the cost of a second run |

On GitHub, Lawcheck writes `.github/workflows/lawcheck.yml`, the workflow of [CI and git hooks](ci.md). GitHub blocks a merge on it only when the branch rules require the check named `check`. GitLab and Azure Pipelines keep every job in one file, so Lawcheck prints the job to add and writes nothing. Azure Repos runs that job for a pull request only through a branch policy of build validation, which you set on the target branch. Lawcheck takes the service from `--on`, else from `.gitlab-ci.yml`, `azure-pipelines.yml` or `.github/`, else from the host of `origin`.

## The question of a setup

A coding agent that writes a first law ends by asking this, in its own words and the user's language:

> **Who runs the check**: nothing does it by itself yet. I recommend before each commit and in CI on each pull request. In CI the change is judged by its own law and by the law of the main branch, so nobody loosens the law together with the code that needs it: the looser law is merged first, the code after. Shall I set up both? You can also have only one, or none.

With no remote there is no CI to set up yet, so it offers the hook alone, and names `lawcheck guard ci --law both` as a later step. When `lawcheck guard` alone shows that a hook or a job runs the check already, it says which, and offers only what is missing. A choice of the user about the law replaces `both`.
