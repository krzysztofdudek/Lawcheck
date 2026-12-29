# JSON documents

With `--json`, every command prints one JSON document to standard output and nothing else. The first field of every document is `schema`. It names the document and its version. The form of a document whose name ends in `/0` may change between versions. `lawcheck-error/1` has a fixed form. Each of its fields keeps its name, its type and its meaning. A later version can add a field. A program that reads `lawcheck-error/1` skips the fields it does not know.

A field that holds no value is null and stays in the document. Two cases differ:

- `findings.line` and `runs.findings.line` are absent for a finding about the whole file;
- `law_changes` is present only when the check compared a base and the law differs.

A string holds the text as it is, a file name or a message included. A format character of Unicode is an invisible mark, such as a zero-width space or a mark that changes the direction of text. Lawcheck writes three kinds of character in a string as escapes, such as `\n`, `\u001b` and `\u202e`:

- the control characters, below U+0020 and from U+007F to U+009F;
- U+2028 and U+2029, which some programs read as line ends;
- the format characters of Unicode, except the joiners U+200C and U+200D.

The printed document holds none of these characters raw. A program that parses the document gets the text unchanged. In the text output, Lawcheck writes the same characters as visible escapes, such as `\x1b` and `\u202e` ([Codes](codes.md#escapes-in-the-output)). In both outputs, Lawcheck writes `[key]` in place of each key it [hides](providers.md#text-that-leaves-the-machine).

This page names a field of a list's items by its path. `findings.code` is the `code` of each item of `findings`.

## lawcheck-check/0

`check` prints this document, with exit 0 or 1. The repository of [The commands](commands.md) has a file `src/core/report.ts` that calls `console.log` on its line 2. In that repository, `lawcheck check --base main --json` prints:

```json
{
  "schema": "lawcheck-check/0",
  "result": "fail",
  "scope": {
    "mode": "change",
    "base": "main",
    "files": 1,
    "law_changed": false,
    "law": null
  },
  "summary": {
    "errors": 1,
    "warnings": 0,
    "debt": 0,
    "not_read": 0,
    "waivers": 0,
    "unresolved": 0
  },
  "findings": [
    {
      "code": "no-console",
      "rule": "no-console",
      "severity": "error",
      "blocking": true,
      "debt": false,
      "scope": "file",
      "file": "src/core/report.ts",
      "line": 2,
      "type": "library",
      "message": "writes to the terminal with console.log",
      "amount": null,
      "before": null,
      "why": "Only the command layer writes to the terminal."
    }
  ],
  "waivers": [],
  "unresolved": [],
  "reviews": {
    "missing": 0,
    "calls_made": 0,
    "passes_recorded": 0
  },
  "next": {
    "command": null,
    "text": "fix src/core/report.ts:2"
  }
}
```

| Field | Value |
|---|---|
| `result` | `fail` when a finding has severity error, else `pass`; a finding of debt has severity error only under `--strict` |
| `scope` | what the check judged |
| `scope.mode` | `change` for a [check of the change](concepts.md#check-of-the-change), `full` with `--full`, `paths` for named files |
| `scope.base` | the base as given, or null without one |
| `scope.files` | the count of changed files, or under `paths` of the named files |
| `scope.law_changed` | true when the change touches `.lawcheck/law.yaml`, `.lawcheck/config.yaml` or a rule file |
| `scope.law` | the folder of `--law` or the ref of `--law-from` as given, else null |
| `scope.law_changes` | present only when a base was compared and the law differs: a list of what the change does to the law, in words ([What a check judges](change.md)) |
| `summary` | counts over the change |
| `summary.errors` | findings of the change with severity error, and those of rules about the whole project, whose file may lie outside the change; under `--strict`, an error of the debt counts in `summary.debt` and in `findings.blocking` alone |
| `summary.warnings` | findings of the change with severity warning, and those of rules about the whole project |
| `summary.debt` | findings that the change did not bring: the old ones in the changed files, and with `--full` all those outside the change, without `uses-not-read` |
| `summary.not_read` | code files outside the change whose uses no reader reads, under `--full` ([`uses-not-read`](languages.md#uses-not-read)) |
| `summary.waivers` | waivers in the files of the change |
| `summary.unresolved` | unresolved uses in the files of the change |
| `findings` | every finding, those of the change first, then the debt, then `uses-not-read` for the files outside the change |
| `findings.code` | the rule's id for a finding of a rule, or the code, such as `forbidden-use` ([Codes](codes.md)) |
| `findings.rule` | the id of the rule the finding concerns, or null for a code that concerns none |
| `findings.severity` | `error` or `warning` |
| `findings.blocking` | true for severity error |
| `findings.debt` | true for a finding that the change did not bring ([Old findings and new ones](change.md#old-findings-and-new-ones)) |
| `findings.scope` | `project` for a finding of a [rule about the whole project](law.md#scope), which may be older than the change; else `file` |
| `findings.file` | the path from the root |
| `findings.line` | the line, from 1; absent for a finding about the whole file |
| `findings.type` | the id of the file's type, or an empty string for a file with no type, as in `untyped-file` |
| `findings.message` | what is wrong |
| `findings.amount` | the number a script rule gave with the finding, else null ([Script rules](script-rules.md#the-return-value)) |
| `findings.before` | for a new finding with an `amount`, the smaller number the file had at the base under the same message, else null |
| `findings.why` | the rule's `why`, or the line that explains the code |
| `waivers` | every waiver, in the change and in the debt |
| `waivers.file` | the file of the waiver |
| `waivers.line` | the line of its marker |
| `waivers.rule` | the rule it waives |
| `waivers.debt` | true for a file outside the change |
| `waivers.waived` | how many findings it dropped |
| `waivers.reason` | the text after `--` |
| `waivers.added` | true for a waiver that the file did not hold at the base, false for one it held there and for a waiver of debt, null where the check compared no base, as under `paths` ([What a check judges](change.md#waivers-a-change-adds)) |
| `unresolved` | every use the readers found and could not tie to one file |
| `unresolved.file` | the file that holds the use |
| `unresolved.line` | the line of the use |
| `unresolved.what` | the name or path of the use as the reader reads it |
| `unresolved.answer` | `ambiguous` or `none` |
| `unresolved.reason` | for `none`, `unfollowed` or `unowned` when the readers give one, else null |
| `unresolved.candidates` | the files an `ambiguous` use could name, or for `unowned` the one file it names, else empty |
| `unresolved.debt` | true for a file outside the change |
| `reviews` | the reviewer rules in this run |
| `reviews.missing` | `not-reviewed` findings |
| `reviews.calls_made` | the requests this run sent |
| `reviews.passes_recorded` | the new lines in `.lawcheck/verdicts` |
| `next` | the next step, or null when the check passes |
| `next.command` | the command alone, where the step is one command, else null |
| `next.text` | the step in words, as the `next:` line of the text output |

A finding of a rule about the whole project that names no file has the law file as `findings.file`, the line of the rule as `findings.line` and an empty `findings.type`.

## lawcheck-error/1

Every command but `doctor` prints this document when it ends with exit 2. `doctor` prints it too when `NODE_OPTIONS` holds `--permission`.

| Field | Value |
|---|---|
| `result` | always `error` |
| `findings` | always an empty list. A program that reads `findings` alone has to read `result` too, or it takes a broken law for a pass |
| `other_findings` | present only when a script rule crashed and `check` went on ([rule-crashed](codes.md#rule-crashed)): what the other rules found, each item as `findings` of `lawcheck-check/0`. It may be empty |
| `errors` | every error, sorted by file and line |
| `errors.code` | the code ([Codes](codes.md)) |
| `errors.file` | the file, or null where there is no place |
| `errors.line` | the line, or null |
| `errors.message` | what is wrong |
| `errors.why` | the line that explains the code |
| `calls_made` | the requests this run sent to the reviewer before it ended; present only when it sent any, and then after `errors` |
| `next` | the next step for the first error |
| `next.command` | the command alone, where the step is one command, else null |
| `next.text` | the step in words |
| `next.lines` | what to paste, one line each; present only where the step has lines to paste, as for `hook-in-the-way` |

## lawcheck-init/0

`init` prints this document, with exit 0.

| Field | Value |
|---|---|
| `root` | the path of the new root below the top of the git work tree, `""` at the top |
| `created` | the files `init` wrote, from the new root |
| `kept` | the files that were there and stay as they were |
| `next` | the next step |
| `next.command` | null |
| `next.text` | the step in words; it starts with a warning when git ignores `.lawcheck/law.yaml` |

## lawcheck-prime/0

`prime` prints this document, with exit 0.

| Field | Value |
|---|---|
| `text` | the whole text output |
| `characters` | the length of `text` in code points |

## lawcheck-explain/0

`explain` prints this document, with exit 0. `subject` says which of the six forms follows: `file`, `directory`, `type`, `rule`, `tree` or `uses`.

| Field | Value |
|---|---|
| `subject` | `file`, `directory`, `type`, `rule`, `tree` or `uses` |

For a file, these fields follow `schema` and `subject`:

| Field | Value |
|---|---|
| `path` | the path from the root |
| `exists` | false for a file that does not exist yet |
| `type` | the id of its type, or null |
| `chain` | the ids from the root type down to its type |
| `about` | the `about` of its type, or null |
| `none` | the reason it has no type, or null |
| `matched` | one item per type of the chain |
| `matched.type` | the type |
| `matched.pattern` | the first pattern of the type that matches the path |
| `matched.content` | the type's `content`, or null |
| `not_matched` | the subtypes whose paths match and whose `content` does not |
| `not_matched.type` | the subtype |
| `not_matched.content` | its `content` |
| `then` | for a path whose type depends on its text, which type each text would give, or null |
| `may_use` | the list in force, or null when no type on the way up has `may_use` |
| `may_use.types` | the types its files may use |
| `may_use.from` | the type above whose list holds, or null for the file's own type |
| `uses` | whether its uses are read, or null when no list is in force |
| `uses.read` | true when a reader reads the file |
| `uses.language` | the reader's language, or null when no reader reads the file, and for a `.vue` or `.svelte` file with no script block, which uses nothing |
| `rules` | every rule of the chain |
| `rules.id` | the rule |
| `rules.kind` | `script` or `reviewer` |
| `rules.status` | `enforced` or `advisory` |
| `rules.why` | the rule's `why` |
| `rules.from` | the type that lists it |
| `rules.review` | `reviewed`, `failed`, `too-large` or `not-reviewed`, or null for a script rule or a file that does not exist |
| `waivers` | the waivers in the file |
| `waivers.line` | the line of the marker |
| `waivers.rule` | the rule it waives |
| `waivers.reason` | the text after `--` |

For a directory, these fields follow `schema` and `subject`:

| Field | Value |
|---|---|
| `path` | the folder, with a trailing `/` |
| `files` | the count of files git lists below it |
| `types` | one item per type that has files there, and one with `type` null for the files with no type |
| `types.type` | the type, or null |
| `types.files` | its count of files |

For a type, these fields follow `schema` and `subject`: `chain`, `about`, `may_use`, `rules` (without `review`) and `files`. They have the meanings above. The document of a type also holds five fields of its own:

| Field | Value |
|---|---|
| `id` | the type |
| `paths` | its patterns, as the law writes them |
| `content` | its `content`, or null |
| `language` | the [language](law.md#language) its files without an ending are read as, its own or that of the nearest type above it, or null |
| `subtypes` | the ids of its subtypes |

`waivers` is false when the type's files take no waivers, else true. `files` lists the paths of the type's files.

For a rule, these fields follow `schema` and `subject`:

| Field | Value |
|---|---|
| `kind` | `script` or `reviewer` |
| `status` | `enforced` or `advisory` |
| `scope` | `files`, or `project` for a rule about the whole project |
| `why` | the rule's `why` |
| `file` | the rule file, such as `.lawcheck/rules/no-console.mjs` |
| `context` | the paths of its `context`, or null |
| `companion` | the path of its `companion`, or null |
| `reviewed` | for a reviewer rule, how many of its files have a verdict; null for a script rule |
| `reviewer` | for a reviewer rule, the reviewer in force; null for a script rule and with no reviewer set |
| `reviewer.name` | its name under [`reviewers`](config.md#several-reviewers); absent with one `reviewer` |
| `reviewer.provider` | the provider |
| `reviewer.model` | the model, or null when a program runs its own default |
| `reviewer.from` | for each key of the `reviewer` section that a place sets, that place: `.lawcheck/config.yaml`, `.lawcheck/config.local.yaml` or the name of a variable |

`id` is the rule. `types` names each type that lists it. `files` names the files it binds: each file whose type, or a type above it, lists the rule.

For a tree, from `explain <path> --tree --json`, these fields follow `schema` and `subject`:

| Field | Value |
|---|---|
| `path` | the path from the root |
| `language` | the language the reader parsed, such as `typescript`; null for a file with no reader |
| `absent` | null, or why the tree is absent: `no-reader` or `reader-failed` |
| `nodes` | every node of the tree, each before its children, in the order of the text; null when the tree is absent |
| `nodes.type` | the node's type in the grammar |
| `nodes.named` | false for a keyword or a punctuation mark, true for the other nodes |
| `nodes.field` | the name its parent gives the node, or null |
| `nodes.start` | where the node starts in the file's text |
| `nodes.end` | where the node ends in the file's text |
| `nodes.line` | the line of `start`, counted from 1 |
| `nodes.column` | the column of `start` in its line, counted from 0 in UTF-16 code units |
| `nodes.parent` | the index of the node's parent in `nodes`, or null for the root |

A script rule can walk `await file.tree()` from the root, each node before its children. It then meets the nodes of `nodes`, in the same order. Each node of a rule has the same keys, with `children` in place of `parent`, and also `text`, `parent` and `child` ([Script rules](script-rules.md#the-syntax-tree)).

For the uses of a file, from `explain <path> --uses --json`, these fields follow `schema` and `subject`:

| Field | Value |
|---|---|
| `path` | the path from the root |
| `type` | the id of its type, or null |
| `may_use` | the list in force, as for a file, or null |
| `read` | true when a reader reads the file |
| `language` | the reader's language, or null when no reader reads the file, and for a `.vue` or `.svelte` file with no script block |
| `uses` | one item per use, in the order of the lines |
| `uses.line` | the line of the use |
| `uses.answer` | `file`, `outside`, `ambiguous` or `none` |
| `uses.what` | the file it reaches, or the name the code writes |
| `uses.file` | the file of the repository it reaches, or null |
| `uses.type` | the type of that file, or null |
| `uses.verdict` | `allowed`, `forbidden` or `unresolved` |
| `uses.reason` | `unfollowed`, `unowned` or null, for a use with no file |
| `uses.candidates` | the files a use may name, or an empty list |
| `uses.candidates.file` | one such file |
| `uses.candidates.type` | its type, or null |

## lawcheck-try/0

`try` prints this document, with exit 0 or 1.

| Field | Value |
|---|---|
| `rule` | the rule's id |
| `law` | the folder of `--law` as given, else null |
| `rule_file` | the file of `--rule-file` as given, else null |
| `types` | the ids of `--types`, else null |
| `files` | the count of chosen files |
| `summary` | counts over every answer |
| `summary.findings` | the findings left after waivers |
| `summary.files_with_findings` | the files with at least one |
| `summary.waived` | the findings that waivers dropped |
| `summary.calls_made` | the requests this run sent |
| `runs` | one item per file and answer |
| `runs.file` | the file, or null for what a [rule about the whole project](law.md#scope) finds and names no file for |
| `runs.attempt` | the answer's number, from 1; 1 for a script rule |
| `runs.verdict` | `pass` or `fail`, or null for a script rule and in a dry run |
| `runs.findings` | the findings after waivers; empty in a dry run |
| `runs.findings.line` | the line, or absent for the whole file |
| `runs.findings.message` | what is wrong |
| `runs.findings.amount` | the number the script rule gave with the finding, else null |
| `runs.findings.severity` | `error` for an enforced rule, `warning` for an advisory one |
| `runs.findings.scope` | `project` for a rule about the whole project, else `file` |
| `runs.waived` | the findings that waivers dropped |
| `runs.answer` | the reviewer's answer as it came, or null for a script rule and in a dry run |
| `runs.prompt_chars` | the size of the prompt in characters, or null for a script rule |
| `next` | null |

For a rule about the whole project, `files` counts every file git lists, and `runs` holds one item for each file with a finding and one for the findings that name no file.

## lawcheck-docs/0

`docs` prints this document, with exit 0. Without a topic, the document holds these fields:

| Field | Value |
|---|---|
| `topics` | every page, in reading order |
| `topics.id` | the id `lawcheck docs` takes |
| `topics.title` | the title |

With a topic, the document holds `id`, `title` and `text`. `text` holds the Markdown of the page, with its links unchanged.

| Field | Value |
|---|---|
| `id` | the page's id |
| `title` | its title |
| `text` | the page |

## lawcheck-doctor/0

`doctor` prints this document, with exit 0 or 2, except when `NODE_OPTIONS` holds `--permission`: it then prints `lawcheck-error/1`.

| Field | Value |
|---|---|
| `result` | `pass` when no check failed, else `fail` |
| `checks` | the ten checks, in their order ([The commands](commands.md)) |
| `checks.id` | the check, such as `node` |
| `checks.state` | `ok`, `note`, `fail` or `skip` |
| `checks.message` | what the check found |
| `checks.details` | a list of lines about the check, present only when there are some; the `readers` check lists each configuration file a reader could not read |
| `checks.next` | the next step for a `note` or `fail`, or null |
| `checks.next.command` | the command alone, such as `lawcheck init`, where the step is one, else null |
| `checks.next.text` | the step in words |

## lawcheck-guard/0

`lawcheck guard --json` prints this document. A `hook-in-the-way` is a `lawcheck-error/1` whose `next.lines` holds the lines to add.

| Field | Meaning |
|---|---|
| `place` | `commit`, `push` or `ci`, or `null` for `guard` alone |
| `state` | `off`, `on`, `written` when a file was written or git was set, or `shown` when the job was only printed |
| `wrote` | the files that were written |
| `set` | `core.hooksPath=.githooks` when the command set it, else `null` |
| `places` | with `guard` alone, one entry for each of `commit`, `push` and `ci` |
| `places.place` | the place of one entry |
| `places.on` | whether it runs the check |
| `places.file` | the file that runs it or may run it, or `null` |
| `places.unsure` | the line from which nobody can tell whether it runs the check, or `null` |
| `text` | the text output of the command |
| `next` | `command` and `text` of the step to take, or `null` |

## SARIF 2.1.0

SARIF 2.1.0 is the format of findings that GitHub code scanning reads. With `--sarif <file>`, `check` also writes its findings to that file in this format ([Findings in the pull request](ci-findings.md#_3-show-the-findings-in-github-code-scanning)). `check` writes the file when it ends with exit 0 or 1. With exit 2, it writes no file, because a file with no result would tell code scanning that every open alert was fixed. A file already at that path then stays as it was. When `check` cannot write the file, it stops with `file-unwritable` and exit 2. Lawcheck writes an API key of the reviewer as `[key]` in the file, as in the JSON.

Code scanning takes each upload of a branch as the whole analysis. It closes as fixed every alert that the upload lacks. A [check of the change](concepts.md#check-of-the-change) holds no finding of a file outside the change, but for those of rules about the whole project. The optional recipe of [Findings in the pull request](ci-findings.md#_3-show-the-findings-in-github-code-scanning) therefore writes the file from `check --full`, which holds the findings of every file, and so adds an audit of the whole code to the job. Without `--strict`, [debt](concepts.md#debt) fails nothing, so the exit code stays that of the change. The job also runs a second check with the law of the base. The second check writes no file, since its findings would replace those of the first.

The file validates against the SARIF 2.1.0 schema of OASIS. It holds one run. The run holds one result for each item of `findings` in `lawcheck-check/0`, in the same order. The results include the debt.

| Field | Value |
|---|---|
| `version` | `2.1.0` |
| `runs.tool.driver.name` | `Lawcheck` |
| `runs.tool.driver.semanticVersion` | the version that `lawcheck --version` prints |
| `runs.tool.driver.rules` | one item for each code that the results hold, sorted by `id` |
| `runs.tool.driver.rules.id` | the code, as in `findings.code` |
| `runs.tool.driver.rules.shortDescription.text` | the `why` of the code's first finding; `fullDescription.text` holds the same |
| `runs.tool.driver.rules.help.text` | the `why`, then the command that tells more: `lawcheck explain --rule <id>` for a rule, `lawcheck docs codes` for a code of Lawcheck |
| `runs.results.ruleId` | `findings.code` |
| `runs.results.ruleIndex` | the place of the code in `rules`, from 0 |
| `runs.results.level` | `findings.severity`: `error` or `warning` |
| `runs.results.message.text` | `findings.message` |
| `runs.results.properties.scope` | `findings.scope`: `project` or `file` |
| `runs.results.locations.physicalLocation.artifactLocation.uri` | the path of the file from the top of the git work tree, which is where GitHub looks for it; each byte other than a letter, a digit, `-`, `.`, `_`, `~` and `/` is written as `%` and two hexadecimal digits |
| `runs.results.locations.physicalLocation.artifactLocation.uriBaseId` | `%SRCROOT%` |
| `runs.results.locations.physicalLocation.region.startLine` | `findings.line`, or 1 for a finding about the whole file |

Next: [The Claude Code plugin](plugin.md)
