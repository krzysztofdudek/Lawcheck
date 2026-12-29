# Questions

## Package managers

Lawcheck installs with npm, pnpm, Yarn 1, Yarn 4 with `nodeLinker: node-modules` or `nodeLinker: pnpm`, and Bun with Node 24 on the `PATH`. Under Yarn Plug'n'Play, a Lawcheck installed in the project stops with `unsupported-environment`. In `.lawcheck/config.yaml`, set the `runner` setting to the package manager of your project. The Claude Code plugin then starts Lawcheck through that package manager. `lawcheck prime` names that command to the agent. [Supported environments](support.md#package-managers) gives the command that starts Lawcheck under each package manager.

## Windows and macOS

Lawcheck runs on Linux, macOS and Windows, with Node 24 or later and git 2.34 or later. Lawcheck's tests run on Linux on every push. Before every release, they also run on the newest Windows and macOS machines of GitHub Actions. [Supported environments](support.md#node-git-and-the-systems) says what the tests run on each system.

## Code that leaves the machine

A [plain `lawcheck check`](concepts.md#plain-check) opens no connection and starts no reviewer program. Only `check --review`, `lawcheck try` on a reviewer rule and `lawcheck doctor --reviewer` send a prompt to the reviewer you set. Each call sends one prompt with one judged file, the rule, the files of the rule's `context` and those that the rule's [companion](reviewer-rules.md#files-for-each-judged-file) returns. [Reviewers and keys](providers.md#text-that-leaves-the-machine) says where each provider sends it.

## A key in CI

A CI job needs no key. A plain check calls no reviewer. It reads the passes in `.lawcheck/verdicts`. A pass is the reviewer's [verdict](concepts.md#verdict) of pass for one file and one rule. Run `lawcheck check --review` on a machine with a reviewer, then commit `.lawcheck/verdicts`. For a changed file with no recorded pass of an enforced reviewer rule, Lawcheck reports the error `not-reviewed`. [Reviewer rules](reviewer-rules.md#verdicts) says what a pass holds.

## A script rule that reads other files

Lawcheck calls a [script rule](concepts.md#script-rule) once for each file it binds: each file whose type, or a type above it, lists the rule. The argument `files` holds that one file. `repo.filesOf(typeId)` gives the paths of every file of a type. With `node:fs`, the rule may read any file below the folder that holds `.lawcheck/`. [Script rules](script-rules.md#the-argument-of-check) lists what the rule receives.

## A reviewer rule that needs another file

The reviewer sees one file per call and nothing else of the repository. To give it other files, name them in the rule's `context` in the law. The reviewer then gets them beside every file it judges. For files that differ with each judged file, write a [companion](reviewer-rules.md#files-for-each-judged-file). After a change to a context file, each file that the rule binds needs a new review. [The law file](law.md#context) gives the form.

## Old code that breaks the law

A plain `lawcheck check` judges the files that differ from the [base](concepts.md#base). In those files it fails on what the change brings. A breach that a file already held at the base stays a warning, also when you edit that file ([Old findings and new ones](change.md#old-findings-and-new-ones)). `lawcheck check --full` lists all old breaches as [debt](concepts.md#debt). A finding of debt is a warning. It changes the exit code only when you pass `--strict`. [What a check judges](change.md#full-and-debt) shows the output.

## A new model for the reviewer

When you change the provider or the model of the reviewer, Lawcheck keeps every recorded pass. The key of a pass holds neither the provider nor the model. A file needs a new review when one of these changes:

- the judged file;
- the rule's text or its `why`;
- the name in `reviewer` on the rule, unless the file has a pass under the new name;
- a context file of the rule;
- the companion of the rule, or a file that it returns for the judged file.

[Reviewer rules](reviewer-rules.md#verdicts) lists every part of the key.

## The cost of a review

`lawcheck try <rule> <file> --dry-run` prints the calls a review would make and the size of each prompt. It makes no call. `reviewer.max_calls` caps the requests of one run, or `max_calls` with [several reviewers](config.md#several-reviewers). A run that needs more requests sends none and stops with `too-many-reviews`. [Reviewer rules](reviewer-rules.md#asking-the-reviewer) shows the flags.

## Submodules and nested repositories

A submodule is a repository that git keeps inside another one at a fixed commit. Lawcheck does not look into a submodule, or into a separate repository inside this one. It prints a note when a type's paths reach into one. Give that repository a law of its own and run Lawcheck there. [A monorepo](monorepo.md#_6-leave-a-nested-repository-to-its-own-law) shows the note.

## Generated and vendored files

Lawcheck never judges a file that git does not track and `.gitignore` names, because such a file has no type. A file that git tracks keeps its type even when `.gitignore` names it. To keep a tracked folder out, add it to `.gitignore` and run `git rm --cached -r` on it. You can also keep the folder out of its type with a `!` pattern in the type's `paths`. [The law file](law.md#patterns) gives the syntax of a pattern.

## Another coding agent

Add one line to the agent's instructions file: Run `lawcheck prime` at the start of every session and follow it. The text that `lawcheck prime` prints tells the agent to run `lawcheck check` after each change of code. [Other coding agents](other-agents.md#_1-add-one-line-to-the-instructions-file) shows what the agent reads and what it skips.

## The pages in the terminal

`lawcheck docs` lists the pages that ship with the version you installed. `lawcheck docs <topic>` prints one page. It works without a law, git or a network, because it reads the pages inside the installed package. [The commands](commands.md#docs) gives the flags.

Next: [Changelog](changelog.md)
