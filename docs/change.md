# What a check judges

`lawcheck check` judges the files of the [change](concepts.md#change) and fails on what the change brings. A breach that a file already held at the [base](concepts.md#base) is [debt](concepts.md#debt), which fails nothing. You can therefore add a law that your old code breaks, and no build fails for the old code.

## The base

Lawcheck compares the change with a [base](concepts.md#base). A ref is a name that git resolves to a commit, such as a branch, a tag or a commit hash. Lawcheck takes the base from the first of these five that you give:

1. `--base <ref>` on the command line;
2. the variable `LAWCHECK_BASE`, when it is not empty;
3. in a CI job, the variable that the service sets for the target branch of a pull request, or for the commit before a push: `GITHUB_BASE_REF` in GitHub Actions, `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` and `CI_COMMIT_BEFORE_SHA` in GitLab CI, `SYSTEM_PULLREQUEST_TARGETBRANCH` in Azure Pipelines ([CI and git hooks](ci.md#_5-give-the-base-on-another-ci-service));
4. `base` in `.lawcheck/config.yaml` ([Settings](config.md#base));
5. `origin/HEAD`, where the clone has it.

```text
$ lawcheck check --base main
```

Lawcheck stops with `base-unreachable` and exit 2 in four cases:

- the base names no commit;
- the base shares no history with `HEAD`;
- the repository has no commit yet;
- the base is a commit id of forty zeros, which CI gives as the commit before the push of a new branch.

A shallow clone holds part of the history. In a shallow clone, or in a clone that did not fetch the base's branch, the message names the `git fetch` command that fetches the base.

With no base, a check on a machine counts every file as changed. The first line of its output says so. In a CI job, a [check of the change](concepts.md#check-of-the-change) with no base stops with `base-unreachable`, with `--review` too. Without a base, the check cannot tell the change from [debt](concepts.md#debt). The `next:` line of that error names `--base` and `--full` (`lawcheck docs ci`).

The history of the base has to be in the clone as well. A check in a shallow clone ends as `base-unreachable`. Its `next:` line names the `git fetch` that fixes it.

## The change

The merge base of two commits is the newest commit that both histories hold. Lawcheck finds the merge base of `HEAD` and the base. The change is every file of the working tree that differs from that merge base:

- a file committed on this branch, staged, modified, or new and not ignored, is in the change;
- a deleted file is not;
- a renamed file counts as changed under its new path;
- a change of mode alone counts;
- an edit of a file that you marked `assume-unchanged` or `skip-worktree` in git counts. `git diff` does not show such an edit.

Lawcheck judges each changed file against the rules that bind it. A rule binds a file when the file's type lists the rule, or when a type that the file's type sits under lists it. Lawcheck judges the whole file, and [compares what it finds](#old-findings-and-new-ones) with the text the file had at the merge base.

## Old findings and new ones

Where a rule finds something in a changed file, the same rule then judges the text that file had at the merge base. A finding that the old text held too is old. An old finding is debt. A finding that the old text did not hold is new, and a new finding of an `enforced` rule fails the run.

At the base, `src/orders/parse.ts` holds a function of 80 lines, where the rule allows 60, and three numbers without a name. The change makes the function longer and adds a fourth number:

```text
$ lawcheck check --base main
```

```output
lawcheck: FAIL  2 errors in 1 changed file (against main), 3 findings in debt

src/orders/parse.ts:10  error[functions-stay-small]  the function parse holds 85 lines, and 60 may stand; 80 before this change
  why:  A function read whole is changed safely.
src/orders/parse.ts:41  error[named-numbers]  uses a number without a name
  why:  A number without a name hides what it counts.

next: fix src/orders/parse.ts:10
```

With 75 lines and no fourth number the check passes. Its first line counts the four old findings:

```output
lawcheck: PASS  1 changed file (against main), 4 findings in debt
```

Two findings are equal when they have the same file, the same rule or [code](codes.md) and the same message. The line does not count, so an old finding stays old when it moves down the file. Lawcheck counts equal findings: with three at the base and four now, one is new. The one it shows as new stands on a line that the base did not have, if there is one. A change that takes one breach away and adds an equal one passes. [Waivers](waivers.md) apply first in each text, so a finding whose waiver the change removes is new.

A finding with an [`amount`](script-rules.md#the-return-value) is old when the base held the same message with the same or a larger amount. When the number grew, the finding is new, and `; 80 before this change` after its message gives the old number. A rule that writes the number into its message without `amount` gives another message each time the number changes, so its finding is new then, also when the number fell. A note then names the rule once and says that it can give the number as `amount`. The finding still blocks.

Lawcheck compares the findings of [script rules](script-rules.md), `forbidden-use`, `untyped-file` and the three codes of waivers. It does not compare what a [reviewer rule](reviewer-rules.md) finds, nor `not-reviewed`.

The law of today judges both texts. A rule that comes with the change can therefore be `enforced` from its first day: what it finds in old text is debt. The same holds for a stricter rule, and for a `may_use` list that the change narrows. With `--law` or `--law-from`, the law they name judges both texts. For the old text, `repo.filesOf()`, `is()` and `uses()` answer from the files of the base.

### Files that moved or are new

- Everything in a new file is new. That includes code that the change copied there from a file that stays. A file that a sparse checkout leaves out stays.
- A moved file keeps its old findings. Lawcheck takes a new file and a deleted one for the same file when at least half of the lines of the longer one are in both. Lines without a letter or a digit and the comment at the top of the file do not count. Lawcheck compares the texts itself, so its answer is the same before and after `git add`.
- Lawcheck judges the old text of a moved file at its old place, with the type it had there. A rule that did not bind the file there finds everything new.
- When the change moves the `paths` of a type together with its files, no type takes the old place any more. Lawcheck then judges the old text as the type of the new place, if the law of the base gave the old place a type.
- An `untyped-file` is new when the law of the base gave the file a type, at its old place for a moved file. A change that takes a file out of the reach of the law and edits it therefore fails. Under `--law` and `--law-from`, the law they name says whether the file had a type before. A file that had no type before stays debt when the change edits it.
- A script rule that writes the path of a moved file into its message gives another message for the new path, so that finding is new. A `forbidden-use` that names a moved file stays old.

### When the old text cannot be compared

Where Lawcheck cannot tell whether a finding is old, the finding counts as new. A note under the first line says why:

```text
note: no-console crashed on the old text of src/a.ts, so its findings there count as new
```

| When | What counts as new |
|---|---|
| The rule can read files itself. It imports `node:fs` or another module of Node that reaches files, or a file outside `.lawcheck/rules/` and `node_modules/`. A helper or a package that does so counts too | the findings of that rule in every changed file. Such a rule sees the files of today beside the old text. The note names the rule, the module or the package that reads, and what it reaches, as in `(the package typescript uses node:fs)`. It comes only when one of these findings fails the run |
| The rule crashes on the old text, or takes more than 30 seconds for it | the findings of that rule in that file |
| The rule asks for the tree or the uses, and the old text does not parse where the new text does | the findings of that rule in that file |
| The old text holds more than 16 MiB, or its read takes more than 30 seconds or more memory than the system has left | every finding in that file |
| git keeps the old text in another form, by a filter such as Git LFS, by `ident` or by `working-tree-encoding` | every finding in that file |
| The clone does not hold the old text | every finding in that file |
| The change edits a file with no type, and the law of the base cannot be read | the `untyped-file` of that file |
| The old texts together hold more findings than [one run may](config.md) | every finding in the changed files |

A file that was binary, a symbolic link or a submodule at the base has no old text to judge, so everything found in it is new. What a rule prints while it judges an old text is dropped, because you read what it printed about the text of today.

### To block on every finding

Two checks judge old and new findings alike:

- `lawcheck check --strict` fails on debt too, in every file of the repository;
- `lawcheck check <path>...` judges the files you name with no base, so each finding in them counts. A missing review is only a warning [in this form](#files-you-name), so run it beside the plain check.

The git settings of a repository can name programs that git starts while it reads the files. Lawcheck runs git with these programs turned off:

- a `core.fsmonitor` program, which watches the work tree for changes;
- the hooks that git runs at an event such as a commit;
- an external diff program;
- a `textconv` program, which turns a file into text for `git diff`;
- a filter, which changes a file on its way into or out of git.

Settings you pass to git yourself, through `GIT_CONFIG_PARAMETERS` or `git -c` in an alias, take effect. If one of your own settings names a program, git can start that program.

Git reads some files through a filter, such as the files of Git LFS. Lawcheck compares such a file as its bytes on disk. For such a file, git stores other bytes than the ones on disk. So Lawcheck counts the file as changed when its time or size differs from what git's index records. The index is git's staging area. An edit of such a file that keeps its size is in the change when git compares times below the second. Git can also compare whole seconds only. Then an edit that keeps the size, in the same second as git last wrote that file to the index, is not in the change.

## Rules about the whole project

A script rule with [`scope: project`](law.md#scope) judges the repository as a whole, such as whether a file is there. Every check of the change runs it, with `--full` and `--strict` too, and also when nothing changed. The change can break it without touching the file it reads, for example by deleting another one.

An enforced one blocks until the project keeps the rule, whoever broke it. The first line counts these findings apart, as `1 error about the whole project`. A note says that the change may not be to blame, also when the finding is in a file you changed, because the line that breaks the rule may be older:

```text
note: key-files judges the whole project, so what breaks it may be older than this change
```

These findings are never debt. `summary.errors` and `summary.warnings` of the JSON count them, and `findings.scope` is `project` for each. The `next:` line names an error of the change first.

## --full and debt

```text
$ lawcheck check --full --base main
```

`--full` is a deliberate audit of the whole code, which you run on purpose. [The CI job](ci.md#_2-add-the-workflow) judges only the change on purpose, so that people see findings only about what they change, apart from those of a [rule about the whole project](#rules-about-the-whole-project).

With `--full`, Lawcheck judges every file outside the change as well. The findings in those files are debt, like the [old findings](#old-findings-and-new-ones) of the changed files. A plain check only counts the old findings in its first line, and `--full` lists them. Each finding of debt is a warning, whatever the status of its rule. So without `--strict`, debt never changes the exit code.

Lawcheck prints the debt block, `debt (not from this change)`, after the findings of the change. The block has its own count of findings, files, waivers and unresolved uses. The files whose uses no reader reads stand apart in it, because they break nothing ([`uses-not-read`](languages.md#uses-not-read)). In `--json` each finding of debt has `debt: true`.

With `--strict`, Lawcheck judges every file as `--full` does. A finding of debt is then an error when the same finding inside the change would be one. A finding of an `enforced` rule in an old file is an error. The run then exits 1. A finding of an `advisory` rule stays a warning. So does a finding that is a warning in the change, such as `waiver-unused`. A run can fail only on debt. Its first line then counts the errors in debt apart from the change: `lawcheck: FAIL  3 changed files (against main), 2 errors in debt`. Use `--strict` where a team has paid its debt. Each new breach then turns the branch red until someone fixes it.

## The limits of a plain check

A [plain check](concepts.md#plain-check) calls no reviewer. It judges only the files that differ from the base. Three kinds of change can alter a judgment without changing the file judged:

- a change of the law: `.lawcheck/law.yaml`, `.lawcheck/config.yaml` or a rule file;
- a file whose new text gives it another type: the judgment of each file that uses it can change;
- a file that the language readers consult, such as `tsconfig.json`, `package.json`, `go.mod`, `Cargo.toml`, `composer.json` or a C# project file.

Each of these passes a plain check. Lawcheck judges the files they affect the next time those files change. What the changed law finds in their old text is then debt. Only a file in the change, or a rule about the whole project, fails a plain check with exit 1. A file outside the change can still stop one with exit 2, for example with [type-overlap](codes.md#type-overlap), [file-unreadable](codes.md#file-unreadable), [file-too-large](codes.md#file-too-large), [memory-too-large](codes.md#memory-too-large), [parser-failed](codes.md#parser-failed) or [link-outside-root](codes.md#link-outside-root).

To judge every file after such a change, run `lawcheck check --full`. Lawcheck lists what it finds in old code as debt. Debt blocks nothing. `check` and `doctor` say when the change touches the law.

`check` prints two notes when the change touches the law: `.lawcheck/law.yaml`, `.lawcheck/config.yaml` or a file in `.lawcheck/rules/`. This page calls them the law-change notes. `check` prints the first one only without `--full`:

```text
note: the law changed in this change; lawcheck check --full --base main shows what it finds in the rest of the code
note: this change edits the law that judges it: takes the rule no-console off the type library
```

The second note says what the change does to the law that judges it. A pull request can change that law. It can take a rule off a type, or make a script rule return nothing. Such a pull request then passes its own check. The note names each change that Lawcheck finds when it compares the law with the base:

- a type or a rule added or removed;
- a rule made advisory or enforced, taken off a type or put on one. A type keeps the rules of the types above it, so the note names the highest type that gains or loses a rule. A rule moved from a type to its parent reads only as put on the parent. A moved type gets and loses the rules of its new and old parents, and the note names them;
- a changed `why`, `context`, `about`, `paths`, `content`, `may_use` or `waivers`;
- a `may_use` list that lets a type use more, such as `widens may_use of the type library by command`, or `widens may_use of the type library to any file` when no list is left in force;
- a type whose waivers Lawcheck reads again, such as `reads waivers in the type library`;
- a pattern added to `required` or `ignored`, or taken off one, such as `adds src/gen/** to ignored`;
- an ending added to `data` or taken off it, such as `adds .avsc to data`;
- a signer added or removed, or the key of a signer changed, such as `adds the signer mallory`;
- a type moved under another parent, or to the top of `types`;
- a file of `.lawcheck/rules/`, or `.lawcheck/config.yaml`, added, removed or changed. The note names such a file by its path and not by what it does.

The note shows five items and the count of the rest. When a change has more than five, the note first shows the items whose words say that the law got looser:

- a rule or a type removed;
- a rule made advisory or taken off a type;
- a `may_use` list widened, and waivers read again in a type;
- a pattern added to `ignored` or taken off `required`, and a pattern that starts with `!` added to `required` or taken off `ignored`;
- a signer added or removed, or the key of a signer changed.

Next come the items that may loosen the law, since their words don't say which way the change went:

- a changed `paths` or `content` of a type;
- a type moved;
- a file of `.lawcheck/rules/` changed or removed;
- a `.lawcheck/law.yaml` that changed where Lawcheck can't read one of its two versions.

A type added comes after them, since a type under another can have its own `may_use` or `waivers`. Every other item comes last. That includes `changes may_use of the type library` and `changes the waivers of the type library`, which Lawcheck writes only for a change that lets the type use or waive nothing more.

A new type, or a changed `paths`, can give files to a type that keeps less than the one they had. Every line of the note above can then look harmless. So when a change edits `.lawcheck/law.yaml`, `check` types every file twice, by the law of the base and by the new one. It prints one note for each pair of types where the new one lacks a rule of the old one, or lets the files use more, such as `note: the type pure takes src/core/price.ts, which the law of the base gave to library: it lacks the rule no-console and may also use command`.

A file that had a type and has none now keeps none of its rules and no list, and the note says so: `note: no type takes tools/t.ts now, which the law of the base gave to other: the rule soft and the may_use list no longer hold there`. It does not name a file that the change adds to `ignored`, or a file of `required` that the run already reports as `untyped-file`.

A file that the law of the base gave no type is not named. When Lawcheck cannot read the law of the base, a note says that it cannot tell. The note blocks nothing.

In `--json`, `scope.law_changes` lists every item. The note never changes the exit code of the run, whatever it lists. `lawcheck docs ci` gives a job that checks the change a second time with the law of the base.

## The law of the base

`lawcheck check --base main --law-from main` judges the change by the law of `main` ([`--law-from`](commands.md#law-from-ref)). That law is the `.lawcheck/law.yaml`, `.lawcheck/config.yaml` and `.lawcheck/rules/` of `main`. Lawcheck reads them from git. Lawcheck still judges the files of the work tree. The change is the same as without the flag. A change that takes a rule off a type and breaks that rule fails this check with exit 1. The JSON document and the exit codes are those of any check. When the change edits the law, `check` leaves out the first law-change note. The second note names the commit whose law judged the change:

```text
note: this change edits its own law, and the law of main judged it: takes the rule no-console off the type library
```

`lawcheck doctor` reports the change of the law in its `law-change` check. No line of `check` or `doctor` reports the other two kinds of change of [The limits of a plain check](#the-limits-of-a-plain-check): a file that gets another type, and a file that the readers consult.

The verdicts come from `.lawcheck/verdicts` of the work tree. A pass counts only for the text of the reviewer rule it was recorded under. When the commit's law names [signers](reviewer-rules.md#signed-passes), a pass also needs the signature of one of them. With `--review`, Lawcheck records passes under the commit's text.

A rule of that commit judges the commit's text of `.lawcheck/law.yaml`, `.lawcheck/config.yaml` and `.lawcheck/rules/`, and the work tree's text of every other file. Lawcheck loads the script rules from a copy of the commit's `.lawcheck/rules/` in `.lawcheck/.local/`. It removes the copy when the run ends. A rule imports the helpers of that copy by a relative path.

The copy also holds the commit's `package.json` and `.lawcheck/package.json`. The commit therefore decides what a rule gets for two kinds of import:

- an import of the project's own `name`, which the `exports` of those two files resolve;
- an import of a name that starts with `#`, which their `imports` resolve.

A file that those fields point to outside `.lawcheck/rules/` is not in the copy. An import of such a file stops the rule with `rule-crashed`. The message names the import and the file it leads to.

Any other package that a rule imports by name comes from the work tree's `node_modules`. A file that a rule reads by its path is the work tree's, `.lawcheck/` included. When git lists a file in `.lawcheck/node_modules` or `.lawcheck/.local`, a package that a rule imports could come from the change. The run then stops with `law-from-packages`.

## A law from a folder

`lawcheck check --law <folder>` judges by the law of a folder shaped as `.lawcheck` is: `law.yaml`, and `rules/` with `lib/`. Try a law there before it goes into `.lawcheck/`. The folder lies inside the repository or outside, tracked by git or not. Lawcheck reads nothing else in it, a `config.yaml` neither. Paths in that law are written as they will stand once it is in force, such as `.lawcheck/rules/lib/spec.mjs` for `rules/lib/spec.mjs` of the folder. A symbolic link in the folder is no rule file.

The files it judges are those of the work tree. The settings and the recorded passes are the repository's. The rules load from a copy in `.lawcheck/.local/` that the run removes, so a rule reads no more than a rule in force may. Runs with different folders do not disturb one another. In a repository with no law, the current folder is the root.

The run records nothing and leaves `.lawcheck/` as it found it. A run that is killed leaves the folder `.lawcheck/.local/` behind, empty, when that run made it. A file with no verdict is a `not-reviewed` warning. A note names the folder, and the JSON holds it in `scope.law`. Every error names the file of the folder, and its `next:` line runs the check with `--law` again.

`--law` does not go with `--law-from` or with `--review`. To ask the reviewer about a file under the folder's law, run `lawcheck try <rule> <file> --law <folder>`. A folder with no `law.yaml` ends the run with `usage`.

## Waivers a change adds

A change can also pass its own check by adding a [waiver](concepts.md#waiver) on the line it breaks. `check` prints a note about the waivers that the change adds, under the first line:

```text
note: this change adds 1 waiver: no-console at src/core/shipping.ts:1
```

To find the added waivers, Lawcheck reads each changed file at the merge base of `HEAD` and the base. The law-change notes compare the law with that same commit. Lawcheck compares the waivers of the file at the merge base with those of the file in the work tree, by rule and by reason. The note does not name a waiver that the merge base already holds, even when the change moves it to another line. A file that the change moves to a new path has no waivers at that path in the merge base. So each of its waivers counts as added. The note shows five waivers and the count of the rest. In `--json`, each item of `waivers` has `added` ([JSON documents](json.md)). The note never changes the exit code.

Lawcheck names only the waivers it counts: those with a known rule and a reason, in a file whose type reads waivers. A marker in a file that no type takes waives nothing. The note leaves such a marker out. When a change puts a file under `ignored` to hide it from the law, the second law-change note names the pattern.

## Files you name

`lawcheck check <path or pattern>...` judges the files you name, changed or not, and no others. This form needs no base. It runs in CI, and in a repository with no commit.

Lawcheck reads each path and pattern relative to the folder you run it in. A folder selects its files at any depth. A path that selects nothing, such as a missing file, a file that git does not track and `.gitignore` names or a binary file, adds nothing to the run. The root is the folder that holds `.lawcheck/`. A path outside the root stops the run with the error [`usage`](codes.md#usage). Write a file whose name starts with `-` with `./` before it, as in `./-x.ts`.

This form runs no [rule about the whole project](#rules-about-the-whole-project), and a note counts those that did not run. It prints no debt, no law-change note and no note of added waivers. It takes one flag, `--json`. In this form, `not-reviewed` and `too-large-to-review` are warnings. So a missing review never makes this form exit 1.

## Exit codes

| Exit | Meaning |
|---|---|
| 0 | nothing blocks; warnings are advisory |
| 1 | an error: the code breaks the law |
| 2 | no conclusion: Lawcheck, the law or the setup is broken, and the output names what to fix |

Lawcheck reports a new finding of an `enforced` rule in the change as an error. An error makes the run exit 1. Two kinds of finding are warnings: a finding of an `advisory` rule, and each finding of debt, unless you pass `--strict`. A failing run ends with one `next:` line that says what to do next.

Next: [JSON documents](json.md)
