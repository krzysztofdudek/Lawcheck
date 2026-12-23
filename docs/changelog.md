# Changelog

Lawcheck follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Before you upgrade

- `lawcheck docs upgrade` leads you from 0.1.0 to this version in seven steps. The first three come before the install.
- `lawcheck check` no longer fails on a finding that the changed file already held at the base. Such a finding is now debt, and the check only counts it. A check that failed on an old breach in a file you edited passes now. If your team relies on that failure to clean up old files, no setting brings it back. There are two ways to stay strict: `lawcheck check --strict` fails on every old breach of the repository, and `lawcheck check <files>` with the changed files named judges them with no base (`lawcheck docs change`). The second gives only a warning for a missing review, so run it beside the plain check.
- A plain `lawcheck check` with `--json` or `--sarif` now also lists the old findings of the changed files. In the JSON `findings.debt` is true for them and `findings.blocking` false. A script that counts the items of `findings` counts them too. Read `summary.errors` or `findings.blocking`.
- `lawcheck check`, `try`, `explain` and `doctor` stop with the new code `file-changed` and exit 2 when a file changes while they read it. An editor, a formatter or a build that writes files during the check can cause it. Run the command again once nothing writes to the file that the error names.
- `file-changed` is now a code of Lawcheck, so a law with a rule of that id stops with `law-invalid`. Give the rule another id, and rename its file in `.lawcheck/rules/`.
- The JSON of a run that exits with code 2 (`lawcheck-error/1`) now holds `"result": "error"` and an empty `findings` list. A script that tells such a run by a missing `findings` takes it for a pass. Read `result` first. If you copied the script for GitHub annotations from `lawcheck docs ci-findings`, copy it again, or it shows no errors of such a run.
- `lawcheck prime --json` has no `step` field, because the text is no longer shortened. A program that reads `step` has to stop reading it.
- A script rule that collects something over several files, such as one that looks for a name exported twice, can miss findings when the files to judge hold more than 8 MiB of code. Lawcheck now judges them in portions of 8 MiB, and what the rule keeps in a variable may be gone for the next portion. `lawcheck docs script-rules` already asked rules to keep nothing between files. A rule that judges each file by itself finds the same as before.
- Lawcheck now reads the uses and the syntax tree of files over 512 KiB, which it left out before. A repository with such files can get new findings of `may_use`, and of the script rules that read the tree or the uses. If you do not want a generated file checked, leave it out of the types with a pattern that starts with `!`.
- A run can now stop on such a file. If a file needs more memory than a run may hold, such as 24 MB of generated code, the check ends with `memory-too-large` and exit 2. If reading it takes more than 30 seconds, the check ends with `step-too-slow`. Both name the file, and the `next:` line says what to leave out.
- `lawcheck check --full` and `--strict` no longer count `uses-not-read` as debt, and never give it for documents and data files, such as `.json`, `.md` and `.sql`. In a repository without old breaches the line now reads `debt (not from this change): none`. Files of a language Lawcheck does not read, such as Swift, are counted at the end of that line: `36 files not read for uses`. In `--json`, `summary.debt` is smaller by the same warnings and `summary.not_read` holds the new count. The warnings that are left still stand in `findings` with `debt: true`, so a script that counts those items gets a larger number than `summary.debt`.
- The `types` line of `lawcheck doctor` now counts the code files apart from the rest, for example `8,512 of 8,590 code files have a type; 285 other files have one; 24,504 files are ignored`. Before it said how many of all files have a type, documents and ignored files included. The line `config` now ends with the memory a run may hold. If a script reads these lines, change what it looks for.
- The code `text-too-large` is gone, because a run no longer has a limit on the text of all its files. If a script looks for that code, look for `memory-too-large` instead.
- `uses-not-read` no longer stands at a file. It is now always one warning for a type, at the type's line of the law. In a script rule, `tree()` and `uses()` no longer give `absent: 'too-large'`. A rule that handles that value keeps working.
- The plugins for Claude Code, Codex and GitHub Copilot CLI no longer check your code. In 0.1.0 they ran `lawcheck check` after an edit and before the agent finished, and sent the agent back while its files broke the law. If you have the plugin and no git hook or CI job that runs `lawcheck check`, nothing checks the code after the update unless you or the agent run that command. Set up one of the two before you update the plugin: `lawcheck docs ci` has both.
- The plugin settings `check_after_edit` and `check_before_stop` are gone, and so are the variables `LAWCHECK_PLUGIN_CHECK_AFTER_EDIT` and `LAWCHECK_PLUGIN_CHECK_BEFORE_STOP`. No setting brings the checks back. You can delete the values you set.
- In Codex, open `/hooks` after the update and trust the hook of Lawcheck again. Codex does not run a changed hook until you do.
- A finding of a script rule now has a field `amount`, which takes a finite number. 0.1.0 ignored the field, so a rule that already returns an `amount` of another kind, such as a string or `null`, now stops the run with `rule-crashed`. Give the field another name, or leave it out where there is no number.

### Added

- A type can name the language of files whose name has no ending, such as `language: python` for `tools/deploy`. Lawcheck then reads their uses for `may_use` and gives script rules their syntax tree. Update Lawcheck on every machine and in CI before you write the key, because 0.1.0 stops on it (`lawcheck docs law`).
- A script rule can be about the whole project, such as "this file must exist" or "these two lists agree". Give it `scope: project` in the law. Every check of the change runs it once and gives it all files, and it reads only the texts it asks for. An enforced one blocks until the project keeps it, whoever broke it. The first line counts its findings apart, and a note says that what breaks it may be older than the change. `lawcheck try --rule-file <file> --project` tries one before it goes into the law (`lawcheck docs write-a-script-rule`). Update Lawcheck on every machine and in CI before you write the key, because 0.1.0 stops on it.
- Each finding in `check --json` and `try --json` has a new field `scope`, and so has each result in the `--sarif` file. It is `project` for a rule about the whole project, which can fail a change that broke nothing, and `file` for every other finding (`lawcheck docs json`).
- A check with a base tells the findings a change brings from the old ones. Three breaches of a rule in a file that had two are one new finding, and a file that moved keeps its old ones. A new rule can be enforced from its first day, because what it finds in old text is debt. `--full` and `--json` list the old findings, and `--strict` makes errors of them. A rule that reads files itself, such as one that imports `node:fs`, is not compared: it blocks on old findings as in 0.1.0, and a note names it and the module that reads.
- A script rule and a companion can ask `file.is('library')`. It is true for a file of that type or of a type below it, where `type === 'library'` misses the subtypes (`lawcheck docs script-rules`).
- A finding can give a number as `amount`, such as the lines of a function. Lawcheck writes it where the message holds `{amount}`, and `check --json` and `try --json` give it as `amount`, which is null for a finding with no number.
- With `amount`, the number of a finding may only fall. A function of 80 lines, where the rule allows 60, passes at 75 lines and fails at 85 with `; 80 before this change` after the message. `check --json` gives the old number in the new field `before`. A rule that writes the number into its message without `amount` fails when the number falls too, and a note names the rule.
- `.lawcheck/config.yaml` takes `base`, such as `base: origin/develop`. A check compares with it when `--base`, `LAWCHECK_BASE` and your CI service give no base, and before `origin/HEAD`. `lawcheck doctor` says which of these gave the base. Update Lawcheck on every machine and in CI before you write the key, because 0.1.0 stops on it.
- `lawcheck check --law <folder>` and `try --law <folder>` judge by the `law.yaml` and `rules/` of a folder shaped as `.lawcheck`, so you can try a law without copying it over the one in force. The run records nothing. The JSON of `check` holds the folder, or the ref of `--law-from`, in `scope.law`, and the JSON of `try` holds the folder in `law` (`lawcheck docs commands`).
- `lawcheck try --rule-file <file>` runs a script rule from a file that the law does not hold yet, and `--types <ids>` runs a script rule on the files of those types. The JSON of `try` holds them in `rule_file` and `types`.
- `lawcheck prime` now tells the agent to try a new script rule with `try --rule-file` before it goes into the law.
- `memory` in `.lawcheck/config.yaml` sets how much memory a check may hold, in MiB, such as `memory: 3072`. Without it the limit stays at 1,536 MiB. Raise it when a file you want checked is too large for that. A computer with less memory takes what it has, and `lawcheck doctor` prints the limit in force and what sets it.
- `lawcheck check --tap` judges every file and prints TAP 14 with one result for each rule of the law and for six codes of Lawcheck, so a tool that reads test results can show which rules hold. A line is a plain `not ok` only when it makes the run exit 1; debt and advisory findings are `# TODO`, and a run with exit 2 prints `Bail out!` (`lawcheck docs commands`).

### Changed

- The heading of the debt list in `check --full` is now `debt (not from this change)`, because the list also holds the old findings of the changed files. It was `debt (outside this change)`. Change a script that looks for the old words.
- The agent plugins now come from the last release of Lawcheck. Until now, Claude Code, Codex and GitHub Copilot CLI took the plugin from the newest code on GitHub, so your plugin could be newer than your `lawcheck`. You do not have to install the plugin again.
- `lawcheck check` of a change needs less memory, because it no longer keeps the text of the files that did not change. For one changed file in a large TypeScript repository, 0.1.0 took 430 MB and this version takes 225 MB.
- `lawcheck check --full` needs less memory in a large repository, because it reads and judges the files in portions of 8 MiB and lets each portion go before the next. With a law of 18 rules in a large TypeScript repository, 0.1.0 stopped with `memory-too-large`, and this version finishes with 1,100 to 1,350 MB, more on a computer with more processors. For every file of a large Java repository, 0.1.0 took about 1,400 MB, and this version takes 1,100 to 1,300 MB.
- `lawcheck check` of many files gives its answer sooner, because it reads files on several threads and parses each one once for its syntax tree and its uses. On a computer with 4 processors, a check of every file of a large TypeScript repository took 54 seconds with 0.1.0 and takes 23 seconds now. In a large Java repository it took 26 seconds and takes 14.
- A file can now be of any size up to 536,870,888 bytes, while the check stays within its memory and time. The limits of 16 MiB and 1,048,576 lines for a file, 128 MiB for all files of a run, and 384 MiB of memory for reading one file are gone.
- In a container with less than 1,792 MiB of memory a check may hold less than before: 768 MiB in a container of 1 GiB, where 0.1.0 allowed 870 MiB. The rest is room to stop with `memory-too-large` before the system kills the check without a message. If a check stops there now, give the container more memory.
- `memory-too-large` now says that the limit can be raised, and to how much on this computer. It no longer asks you to narrow the types when no single file is to blame, because that does not help any more.
- The text of `lawcheck prime`, which the plugin gives the agent when a session starts, no longer lists your types and rules. It holds how to work with Lawcheck, which steps are yours, and how many types and rules the law has. The agent asks `lawcheck explain <path>` what holds for a file.
- The same text now tells the agent to run `lawcheck check` itself. It says that no plugin does, and that a git hook or CI, where the repository has one, judges the code by the same check.
- A brace in a pattern of the law, or in a pattern you give `check` or `try`, can now hold a `/`, such as `{apps/web,packages}/**`. One pattern stands for at most 256 patterns this way.
- When a call to the reviewer fails, the `next:` line now fits the failure. A wrong address names `LAWCHECK_REVIEWER_ENDPOINT` only when you set it. A timeout asks you to run the check once more before you raise the reviewer `timeout`, and names the limit in force. A reviewer program that printed nothing is to be started by hand. A certificate that your machine refuses and a connection that was lost are named as such.
- When one file takes too much memory or time, the `next:` line of `memory-too-large` and `step-too-slow` tells an agent to ask you before it leaves the file out of the types. When a rule asked for the file, the line first says to keep the rule from asking for it.
- For `too-large-to-review`, the `next:` line says to split the file or to raise `reviewer.max_chars`, and gives the number of characters it takes.
- For `step-too-slow`, the `next:` line names the file whose `content` pattern to simplify, or the git command to run by hand.
- When every rule that `rules-too-slow` names had not started, the `next:` line no longer tells you to edit those rules. It asks for the rules that ran before them to take less time.
- When a reader of a language fails on a file, the `next:` line gives the address for the report and the way to leave the file out.
- The `config-invalid` messages about a key in the config, about `provider` and about `temperature` name the setting and say what to do with it.
- The `next:` lines for a missing base changed. In a CI job with no base, it now asks for `--base` and keeps `check --full` for a job that judges the whole code. When `origin/HEAD` names a branch that is not there, it gives the one command that repairs it.
- When the same key stands twice in the law or in the config, the message names the key and the line of the first one.
- For a law over its limits at the commit of `--law-from`, the `next:` line asks for another commit, and no longer for a smaller file.
- A finding whose `file` is not a path now says what it is, such as an object.
- The setup skill counts what a draft of the law finds from a folder outside your repository. It no longer puts the draft in the place of `.lawcheck/law.yaml` for the time of a check, so a setup you interrupt leaves your law as it was.
- The setup skill gives the rule files of the law a type at once. Before it writes a script rule, it looks whether a `may_use` list already holds what your project wrote down. A written rule such as "this file must exist" becomes a rule about the whole project.

### Removed

- The setup skill no longer writes advice on the architecture or a target architecture. The files `.lawcheck/advice.md` and `.lawcheck/target.md` that it wrote stay where they are. To redesign your code, use [Drawing Board](https://github.com/krzysztofdudek/DrawingBoard).
- The plugin no longer tells you at the end of a turn that the agent added a waiver or changed the law. `lawcheck check` against a base still names both in its notes.
- The plugin keeps no file for a session. The files of an older plugin stay in its data folder, and nothing reads them, so you can delete them.

### Fixed

- The `next:` line that names `lawcheck check --review` counted only the reviews that block, so the run it named could need more reviewer calls than it said, and stop at `reviewer.max_calls`. It now counts every call, those of advisory rules included.
- The note on a changed law no longer says that a rule was taken off a type when you moved the rule to the parent type. It now says only that the rule was put on the parent. When you move a type, the note now also names each rule the type gets or loses from its new and old parents.
- After a companion returned, `tree()` or `uses()` on a file it had kept said that its call of `check` had ended. It now names `companion`.
- A script rule that wrote a message with a missing part to the channel of its process could end the run with `internal`. It now stops with `rule-crashed`.
- `lawcheck` could write its whole result and then never end, so a script or a CI job waited until its own time limit. It happened now and then, mostly after a check of every file or a large `--json` result. The run now ends once the result is written. A signal now also ends a run whose caller has stopped reading its output.
- On Windows, a hook of the agent plugins could end a process that Lawcheck did not start: one that Windows had given the id of an ended `lawcheck` run. The hook now ends a run by its id only while it is still running.
- On Windows, a `lawcheck` run killed during a call of a program reviewer such as `claude-code` could end a process that Lawcheck did not start. That happened when Windows had given the id of an ended reviewer program to another program. Lawcheck now ends only a process that it can tell the killed run started. A process that the reviewer program started just before the kill can now stay running.
- On Linux and macOS, the agent plugins said that Lawcheck was not installed when the environment held a variable named `path` before `PATH`.
- When `.lawcheck/law.yaml` was a folder, the agent plugins said that the repository had no law, while `lawcheck check` stopped on it. The plugins now hand the agent the error.
- A `too-many-reviews` error could be answered only by a higher limit: `docs codes` told you to name fewer paths to `check`, which `--review` refuses. It now says to review the change in parts.
- `lawcheck doctor --help` did not say that `doctor` takes the base from a CI service.
- A git that the system could not start, for example with a `--base` of 131,000 characters, ended the run with a stack trace and exit code 1. It now ends with `no-git` and exit code 2.
- `lawcheck explain` of a binary file under `required` said that `check` reports it as `untyped-file`. No rule judges a binary file.
- `lawcheck try` and `lawcheck explain` wrote the reader cache in `.lawcheck/.local/`. They now only read it. In Java, Kotlin, C#, Ruby and Rust, a `try` of a rule that reads uses stays slow until a `lawcheck check` has read the uses of such a file.
- On a path with `*` or `\`, `lawcheck try` and `lawcheck explain` cut off the end of the `next:` line.
- `lawcheck init --json` did not name the command that shows which line makes git ignore the law.

## [0.1.0] - 2026-11-27

0.1.0 judges your code as 0.1.0-alpha.6 does. It reads the same law, rules and settings, and it sends the reviewer the same prompt, so every pass in `.lawcheck/verdicts` stays valid.

### Changed

- Install with `npm install --global lawcheck` or `npm install --save-dev lawcheck`, with no `@alpha`. A line that still names `lawcheck@alpha` installs 0.1.0 as well.
- The agent can start the setup skill itself when you ask it for a law. In alpha.6 only `/lawcheck:setup`, or `$lawcheck:setup` in Codex, started it, and the agent told you to type the command. In a folder with no law, the plugin still tells the agent to write no law you did not ask for.
- When the plugin finds no `lawcheck`, its message says to install it with `npm i -g lawcheck`.
- The landing page and the tutorial pages of docs.lawcheck.dev show no film. The text of each page stays.

## [0.1.0-alpha.6] - 2026-11-26

### Before you upgrade

- The note of `lawcheck check` and `scope.law_changes` in `lawcheck check --json` name a wider `may_use` list `widens may_use of the type library by command`, or `widens may_use of the type library to any file`. alpha.5 wrote `changes may_use of the type library` for a wider list and a narrower one alike. A script that finds a wider list by the old words also looks for `widens may_use`.
- The note of `lawcheck check` and `scope.law_changes` name a type whose waivers count again `reads waivers in the type library`. alpha.5 wrote `changes the waivers of the type library`. A script that finds this change by the old words also looks for `reads waivers`.
- `lawcheck check` stops with `config-invalid` on a `.lawcheck/config.local.yaml` that git tracks. Take it out of git with `git rm --cached .lawcheck/config.local.yaml`, or move its settings into `.lawcheck/config.yaml`.
- An untracked `.lawcheck/config.local.yaml` now sets the reviewer of its machine. In alpha.5 no command read that file. A key outside its `reviewer` section is `config-invalid`.
- Each key of the `reviewer` section now has a variable, such as `LAWCHECK_REVIEWER_PROVIDER` and `LAWCHECK_REVIEWER_MODEL`, which alpha.5 did not read. A wrong value in one stops `lawcheck check` with `config-invalid`, where alpha.5 passed the same setting. Look for these variables on each machine and in each CI job, and fix or unset each one that holds a wrong value.
- In a script rule, `import.meta.url` now ends with `?rule=<id>`, and so does the URL of each file the rule imports. That is how each rule keeps its own copies of the modules it shares with other rules. A rule that compares `import.meta.url` with a fixed text, or cuts a path out of it by hand, no longer finds what it looks for: use `fileURLToPath(import.meta.url)`, `import.meta.dirname`, `import.meta.filename` or `new URL('./x', import.meta.url)`, which give the same paths as before.

### Notes of 0.1.0-alpha.5, corrected

The notes of 0.1.0-alpha.5 are wrong in eleven places. Two are under Fixed below, and one under Security. These lines correct the other eight:

- The messages of the Claude Code plugin about a check, a waiver, a change to the law or a missing reviewer start with `Lawcheck:`. Three messages at the start of a session do not. In a folder with no law the message starts "The Lawcheck plugin is on". With a wrong `runner`, or when `lawcheck prime` did not run, it starts "This repository has a Lawcheck law". The notes said every message starts with `Lawcheck:`.
- `lawcheck doctor` reads the uses of the files whose `may_use` list is in force, as `check --full` does. Under a law with no `may_use` it reads no use and names no configuration file. The notes said it reads the uses of every file.
- A push in GitHub Actions or Azure Pipelines takes its base from `--base`, from `LAWCHECK_BASE` or from `origin/HEAD`. The notes said it needs `--base`.
- With a reviewer rule and no reviewer set, alpha.4 already said so in `lawcheck doctor`, and a check on your machine failed with `not-reviewed`. The line in `lawcheck prime` and the message of the Claude Code plugin are what alpha.5 adds. The notes said that nothing in alpha.4 said so until CI failed.
- In Copilot CLI the output of a hook has no field for a message to you. A hook can print progress lines to the timeline of the session, and the plugin prints none, so its messages reach you through the agent. The notes said that Copilot CLI gives a plugin no way to write to you.
- The setup skill proves a `may_use` list or a rule with a probe file that must fail. Two kinds of type get no probe: a type whose paths take no new file, and a type whose list names every type it could use. The notes said it checks each list.
- The note of `lawcheck check` about the waivers a change adds names up to five of them and counts the rest. The note about a change to the law does the same with its items. In alpha.5 it showed first only some of the items that loosen the law, such as a rule taken off a type, so a widened `may_use` list could stay in the count. `--json` lists them all. The notes said the note names each one.
- `untyped-file` covers a file in a new folder only when a pattern of `required` matches it. Outside those patterns, a file that no type takes is still no finding. The notes said that code in a new folder beside the layers no longer escapes the law.

### Added

- One machine can use its own reviewer without a commit. Each key of the `reviewer` section has a variable, such as `LAWCHECK_REVIEWER_PROVIDER` and `LAWCHECK_REVIEWER_MODEL`, and `.lawcheck/config.local.yaml`, which git ignores, takes the same keys. A variable wins over `.lawcheck/config.local.yaml`, which wins over `.lawcheck/config.yaml`. `lawcheck docs config` describes both places under "On one machine".
- `lawcheck doctor` and `lawcheck explain --rule` name the reviewer in force and the place of each of its values. With `--json`, the rule document of `lawcheck explain` has the new field `reviewer`.
- The law that judges a change in CI is now your team's choice in `lawcheck docs ci`: the change's own law, the law of the base with `--law-from`, or both, which the workflow runs as written. The page gives the lines for each choice and says what a choice of one law misses. With the law of the base alone, for example, a change that breaks the law file passes, and once merged it stops every later check by that law, the check of its fix too.
- A coding agent that sets up the CI job is told to ask you first which law judges a change, in `lawcheck docs ci` and `lawcheck docs agent-setup`. A setup writes the job only if you ask.

### Changed

- `lawcheck docs changelog` prints at most 30,000 characters. A longer changelog prints its newest section whole, then the releases before it, newest first, until one does not fit, then a line that names the whole changelog: `docs/changelog.md` in the installed package and https://docs.lawcheck.dev/changelog.html. The line of the next page stays last. `--json` gives the whole page.
- `lawcheck docs agent-setup` and the setup skill now tell the agent to:
  - make each type one unit of the code, such as a package or a layer, with no parent type over the units and no split of a unit by its subfolders;
  - put every folder of tests into one type, and leave a test file beside the code in the type of its folder;
  - ask you where the law starts when the repository has more than one package manifest, or when all its code sits below one folder;
  - ask you about every written rule of the project that the code breaks, all in one message;
  - ask nothing, while it writes the first law, about a use that no written rule forbids;
  - write a script rule only with the file and line of the project's own text that states it;
  - end with a message that has the same labelled parts every time, also after you answer "not now";
  - give in that message the debt count of `lawcheck check --full`;
  - in a target, give each step its whole law;
  - in a target, give with each step the start of the debt line that `lawcheck check --full` prints once that step's law is in place;
  - in a target, make each step forbid its uses at once, so `lawcheck check --full` lists them as debt after your yes, unless you ask that edits to those files keep passing. In alpha.5 a step put those files into a subtype of their own by default.
- When the shell finds no `lawcheck`, the setup skill and `lawcheck docs agent-setup` now tell the agent to give you two ways to install it: one program for every repository on your machine, or a version pinned in your project's `package.json`. In alpha.5 they gave only the first.
- Once you say that Lawcheck is installed, the setup skill and `lawcheck docs agent-setup` tell the agent to go on without asking you to send your request again.
- `lawcheck docs agent-setup` and `lawcheck docs plugin` now say that the setup skill is early and what it can get wrong. Read each type, list and rule it writes before you commit `.lawcheck/`.
- The scripts that show findings on a pull request have a page of their own, `lawcheck docs ci-findings`: annotations on GitHub, a code quality report on GitLab, and GitHub code scanning. In alpha.5 they were a section of `lawcheck docs ci`, which now links the new page.
- `lawcheck check` no longer starts a Node process for each script rule. It starts one, which takes one whole rule after another, and it starts more only while rules still wait, never more than the machine has processors. `lawcheck docs script-rules` describes this under "The runner".
- On Linux and Windows a second process for script rules also needs 896 MiB that the system can give as the check starts, so a machine with little free memory runs its rules one at a time.
- A script rule in a shared process still loads its own copies of the modules it imports. A rule that leaves a timer, a changed global, a printed line or another trace is the last rule of its process, and the next rule gets a fresh one.
- A rule that crashes after another rule of its process runs once more alone, so `rule-crashed` names it in the same words as before.
- In one run Lawcheck now parses a file once, and every script rule that calls `tree()` on it gets that tree. In alpha.5 each rule's call parsed the file again.
- On a check of many files Lawcheck now parses several files at once, on up to four threads. alpha.5 parsed one file at a time.
- The shared process and the trees parsed once were measured on a repository of 4,133 files, on a machine of 14 processors, in containers limited to the processors named. A check of one file under 100 script rules took 0.44 to 0.49 s on 3 processors, where alpha.5 took 1.4 to 1.5 s, and its processor time fell from about 4 s to under 1 s. With 8 script rules on each file, 3 of which read the tree, `lawcheck check --full` took 5.6 to 8.0 s on 4 processors and 15.3 to 18.9 s on 1, where alpha.5 took 30 s and 33 to 37 s.
- `lawcheck check --full` holds more memory where the machine has it, because it keeps the trees it parsed: 1.1 GiB at its peak on that repository, where alpha.5 held 0.45 GiB.
- A run sizes its processes, its threads and its kept trees by the memory the system can give when it starts. In a container with a memory limit, that memory includes what the container's page cache holds, which the system gives back when asked, so a check right after a checkout or `npm ci` is as fast as one in a fresh container.
- In a container limited to 800 MiB the same check finished in about the time alpha.5 took. Under 600 MiB it finished where alpha.5 stopped with `memory-too-large`.

### Fixed

- In alpha.5 the setup skill wrote the test files that prove a list or a rule into your folders for a moment. Its steps now tell the agent to write them into a copy of the repository in a temporary folder. The notes of 0.1.0-alpha.5 said that it changes nothing outside `.lawcheck/`.
- On Windows, after a run that was calling a program reviewer such as `claude-code` is killed, Lawcheck no longer ends a process that another program started under the reviewer program's id after Lawcheck saw that the run was gone. In alpha.5 it could, when that other program had already ended, or when Windows had given the id to a third process, by the time Lawcheck looked. The notes of 0.1.0-alpha.5 said that Lawcheck ends only the processes it started.
- When a change to the law has more than five items, the note of `lawcheck check` now shows a widened `may_use` list before the items that can't loosen the law. In alpha.5 it could stay in the count. `lawcheck docs change` gives the full order, which also covers other changes that may loosen the law and patterns that start with `!`.
- A line you add below the check in the pre-commit hook of `lawcheck docs ci` now runs. In alpha.5 it never did. If you use that hook, copy it again.
- In alpha.5 a run with a large result, such as 8 MB of `lawcheck check --full --json` on a large repository, could write the whole result and then never exit. SIGTERM did not end it, so a CI job waited for its timeout. A run now exits once its result is written.

### Security

alpha.6 judges signed passes as alpha.5 does. These lines correct what the notes of 0.1.0-alpha.5 said about them:

- The notes said that, with the second check of `lawcheck docs ci`, a pull request that adds a signer of its own or takes `signers` out fails. That check reads the signers of the base. A pass that the pull request signed with its own key, or left unsigned, is therefore `not-reviewed`, and the check fails on the file of that pass.
- A pull request that changes only `signers` passes both checks, and its note names the change, such as `adds the signer mallory`. Once it is merged, the passes of that signer count.
- After the merge of a pull request that takes `signers` out, every pass in `.lawcheck/verdicts` counts, signed or not. Ask for a code owner's review of `.lawcheck/`, as `lawcheck docs ci` says under "A change to the law".

## [0.1.0-alpha.5] - 2026-11-25

### Before you upgrade

- A law that uses one of the new keys `signers`, `required` or `ignored`, or a rule that names a `companion`, stops alpha.4 with `law-invalid`. Install alpha.5 on every machine, CI job and git hook that checks the repository before you add one.
- A rule whose id is one of the new codes `law-from-unreachable`, `law-from-packages` and `not-a-signer` stops alpha.5 with `law-invalid`. Give such a rule another id, and its file the same name, before you upgrade.
- A use that could name several files is now a `forbidden-use` when the `may_use` list forbids every one of them, such as a Java star import of a package whose files lie in two forbidden types, or a C# partial class spread over two forbidden types. In alpha.4 such a use only counted as unresolved, so a check that passed there can fail now. The message names the files with their types. Add one of the types to `may_use`, or waive the use with its reason. A use with one allowed file among its candidates still passes.
- The workflow of `lawcheck docs ci` now checks the second time with `lawcheck check --base "$base" --law-from "$base"`. Its alpha.4 version checked out the base's `.lawcheck/law.yaml` and `.lawcheck/rules/` and ran a plain check. When you replace those lines with the new one, a base rule that imports the project by its own `name` or imports a name that starts with `#`, and so reaches a file outside `.lawcheck/rules/`, stops that check with `rule-crashed`. The error names the import and the file. Copy what the rule needs of that file into `.lawcheck/rules/lib/`, import it from there by a relative path, and merge that change into the base first. A file git lists in `.lawcheck/node_modules` or `.lawcheck/.local` stops the same check with `law-from-packages`.
- `scope.law_changes` in `lawcheck check --json` no longer lists the waivers a change adds. A script that read them there reads the items of `waivers` whose `added` is true.
- A `check` or `try` that ends with exit 2 after it sent requests to a reviewer ends its first line with the count, such as `lawcheck: ERROR  1 error, 2 reviewer calls`, and the document `lawcheck-error/1` gains `calls_made`. A program that checks the document against a schema that refuses unknown keys has to allow `calls_made`.

### Added

- The plugins for Claude Code, Codex and GitHub Copilot CLI have a skill that writes the first law of a repository with you: `/lawcheck:setup` in Claude Code and in Copilot CLI, `$lawcheck:setup` in Codex. Only you start it, by typing the command. The agent describes the folders as types, writes the `may_use` lists that the code already keeps, and asks you before it forbids a use that the code already makes. It writes a script rule only from a rule your repository wrote down or a convention that every file keeps, and checks that each list and each rule fails on a file that breaks it. It changes nothing outside `.lawcheck/` and commits nothing unless you ask. When you ask for advice, it writes `.lawcheck/advice.md` with at most three things that the code does not hold today, and three more when you ask for more. When you name where the code should get to, it writes `.lawcheck/target.md` with that law and at most seven steps to reach it. Lawcheck reads neither file.
- Any other coding agent follows the same steps from `lawcheck docs agent-setup`: tell it "Run `lawcheck docs agent-setup` and follow it." In a folder with no law, `lawcheck prime` points the agent at that page, and the plugin tells the agent to write no law on its own. The agent tells you the command that starts the skill instead.
- A script rule can read its file's syntax tree with `await file.tree()` and the uses that `may_use` judges with `await file.uses()`, each use with the file it reaches and that file's type. Lawcheck reads either one only when the rule asks, so a rule that asks for neither costs what it cost in alpha.4. For a file over 512 KiB, a language Lawcheck cannot read or a parse that fails, the rule gets no tree and no uses, and `absent` says which of the three it was. `lawcheck explain <file> --tree` prints the tree of a real file before you write the rule, and `lawcheck docs write-a-script-rule` ends with a rule that reads the tree, so a `fetch()` in a comment is no finding.
- A reviewer rule can name a `companion`, a module in `.lawcheck/rules/lib/` that returns the files that go into the prompt of each judged file alone, such as each test with its spec. A change to the companion or to a file it returned makes the verdicts it fed stale. `lawcheck explain` runs the companion of a rule that has one, and a rule without one keeps its verdicts. `lawcheck docs reviewer-rules` has an example.
- `lawcheck check --law-from <ref>` judges a change by `.lawcheck/law.yaml`, `.lawcheck/config.yaml`, `.lawcheck/rules/` and the `package.json` files of another commit, so a change that loosens its law and breaks it fails. `lawcheck docs commands` says what it reads from that commit.
- A plain `lawcheck check` in GitHub Actions, GitLab CI and Azure Pipelines finds its base from the variables of the pull request: `GITHUB_BASE_REF`, `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` (and `CI_COMMIT_BEFORE_SHA` for a push) and `SYSTEM_PULLREQUEST_TARGETBRANCH`. `--base` and `LAWCHECK_BASE` still come first, and the variable comes before `origin/HEAD`. In alpha.4 the first run in CI stopped with `base-unreachable` until you added `--base`. A push in GitHub Actions or Azure Pipelines still needs `--base`.
- `lawcheck check --strict` judges every file as `--full` does, and a finding in old code fails the run with exit 1 when the same finding in the change would. A team that paid its debt can keep it at zero.
- `lawcheck check --sarif <file>` also writes the findings in SARIF 2.1.0 for GitHub code scanning. `lawcheck docs ci` has the step that uploads it.
- The law takes two keys at the top, `required` and `ignored`, each a list of patterns. A text file under `required` that no type takes is the new finding `untyped-file`, so code an agent puts in a new folder beside the layers no longer escapes the law. A file under `ignored` has no type. `lawcheck explain` and `lawcheck prime` name both.
- `lawcheck check` names each waiver that a change adds in a note under the first line, such as `note: this change adds 1 waiver: no-console at src/core/shipping.ts:1`, and each item of `waivers` in `--json` has `added`. In alpha.4 a check named an added waiver only when the change also edited the law. The Claude Code plugin tells you once, at the end of a turn in which the agent added a waiver or changed or deleted a file of the law, what it added, changed and deleted.
- The Lawcheck plugin works in Codex CLI. `codex plugin marketplace add krzysztofdudek/Lawcheck` and `codex plugin add lawcheck@lawcheck-marketplace` install it, and Codex runs its hooks after you trust them in `/hooks`. The agent gets the law when a session starts, a check after each edit that sees the files of `apply_patch`, and up to three returns before it finishes. A file the agent writes through the shell gets no check after the edit, and the check before the end of the turn catches it. `lawcheck docs codex-cli` has the steps.
- The Lawcheck plugin works in GitHub Copilot CLI. `copilot plugin marketplace add krzysztofdudek/Lawcheck` and `copilot plugin install lawcheck@lawcheck-marketplace` install it. The agent gets the same law, checks and returns as in Codex, the check after an edit sees `create` and `edit`, and the plugin sends the agent back once at the end of a turn to tell you its message, since Copilot CLI gives a plugin no way to write to you. `lawcheck docs copilot-cli` has the steps.
- Cursor loads the Lawcheck plugin for Claude Code through its support for Claude Code plugins, so `claude plugin marketplace add krzysztofdudek/Lawcheck` and `claude plugin install lawcheck@lawcheck-marketplace` install it for both. No session of Cursor has run the plugin; `lawcheck docs cursor` says what was checked and what was not.
- `lawcheck doctor` names each `tsconfig.json`, `jsconfig.json`, `package.json`, `composer.json`, `compile_commands.json` or `pnpm-workspace.yaml` that a reader could not parse, with its line and column, since the uses that need such a file stay unresolved and no `may_use` list judges them. Its `readers` check shows `note`, and in `--json` it has `details`. `doctor` now reads the uses of every file to find these files, so it takes about as long as `check --full`.
- `lawcheck docs ci` has the sections "Pull requests from a fork" and "Findings in the pull request", with scripts for GitHub annotations and a GitLab code quality report, and a step that runs `lawcheck doctor` on your machine instead of in the job. `lawcheck docs adopt-in-an-existing-repository` has the section "Bring in a may_use list", for old code that already breaks the list.

### Changed

- A check of one changed file in Java, Kotlin, C#, Ruby or Rust reads what the other files declare from a cache in `.lawcheck/.local/readers/` and parses again only the files that changed and the files whose uses it reads. There was no cache in alpha.4. The output is the same with the cache and without it.
- The note about a change to the law names a type moved under another parent, such as `moves the type library from source to script`, and each pattern a change adds to `required` or `ignored` or takes off. In alpha.4 a moved type gave `edits .lawcheck/law.yaml without changing a rule or a type`.
- With a reviewer rule in the law and no reviewer in `.lawcheck/config.yaml`, `lawcheck prime` tells the agent that a plain check and CI fail on every file the rule judges, and the Claude Code plugin tells you once per session. In alpha.4 nothing said so until CI failed with `not-reviewed`.
- The `next:` lines that told the agent to edit `.lawcheck/config.yaml` now tell it to ask you, as `lawcheck prime` does.
- Every message of the Claude Code plugin starts with `Lawcheck:`, and a hook that fails prints `Lawcheck plugin:` before the cause. In alpha.4 some started with `lawcheck:`, as the tool's own output does.
- A script rule may return `line: null` for a finding about the whole file. In alpha.4 the rule was `rule-crashed`.
- The documentation is at https://docs.lawcheck.dev, and https://lawcheck.dev introduces Lawcheck. A page that alpha.4 named at `lawcheck.dev/<page>` redirects to the same page at the new address.
- Settings gives the line of `pnpm-workspace.yaml` that installs the new versions of Lawcheck and Runes on the first day after a release, `minimumReleaseAgeExclude: [lawcheck, "@chrisdudek/runes"]`, and the line of `.yarnrc.yml` for Yarn 4.15.0 and later. Supported environments and Install say what pnpm 11 and later and Yarn 4 do on that day, and link to Settings.
- `lawcheck docs languages` lists the forms each language's reader does not read, and says that a C# file uses a type of another project only when its project holds a `ProjectReference` to that project.
- The npm package and the Claude Code plugin include the MIT licence of cross-spawn, which they use on Windows.

### Fixed

- `check --full` in a large Java repository, with a law that reads the uses of every Java file, no longer stops with `memory-too-large` at the last file it parsed, such as a Kotlin build script of a few lines.
- A script rule whose background work throws after the rule's last result is `rule-crashed`: a timer it unrefs, a `node:crypto` job such as pbkdf2, or a wait on shared memory. In alpha.4 such a rule passed or failed depending on how many other files the run judged.
- When a script rule leaves a timer behind, such as `setTimeout(() => process.exit(1), 20)`, Lawcheck no longer blames the next file the rule judges: `rule-crashed` then ends with "after a call that left work running" and names no file.
- A script rule that puts a large value in a field of a finding other than `message`, `file` and `line` no longer ends the run as `memory-too-large`, since the run ignores those fields. When a run does pass its memory while a rule judges files, the error names that rule.
- A script rule that prints a lot, such as `console.log` in a loop while you debug it, no longer piles what it prints up in its own process. In alpha.4, outside Windows, the memory guard did not look there, and a rule that printed a large amount ended the run with `memory-too-large` and a `next:` line that asked you to free memory. A print now waits until Lawcheck has read it, and that wait counts toward the rule's 30 seconds.
- A caller that reads Lawcheck's standard error slower than a script rule prints now gets every line. In alpha.4, outside Windows, Lawcheck exited once its result was written, so such a caller got the first lines and the last of them cut. Lawcheck now exits once the caller has taken them all. A run that a signal, `memory-too-large` or `step-too-slow` ends does not wait.
- When a script rule throws an error with a long first line, such as a line of a minified file, `rule-crashed` shows at most 4,096 characters of it and ends with how many it left out, such as `… (cut: 96,178 more characters)`. In alpha.4 it showed the whole line, so an error of 50 MB printed 52 MB, in text and in `--json`.
- `rule-crashed` says "an error with no message" for a rule that throws an error with an empty message, where alpha.4 ended the line at the colon. For a thrown object with a `message`, such as `{ code: 'E_X', message: 'no config' }`, it shows that message, where alpha.4 showed "[object Object]". A finding whose `message` is no string, such as the number 42, gives "returns a finding whose message is the number 42, not a string", where alpha.4 said that the finding had no message.
- A plain `lawcheck check` no longer misses a file edited in the same second as the last commit or `git add` when the edit keeps the file's size. In alpha.4 it printed `PASS  nothing changed`.
- A reviewer's answer that holds a `fail` and a pass is a fail, and a pass is a bad answer when the answer also holds a verdict such as `"Fail"`, the key `verdict` twice in one object, or a `"verdict": "fail"` outside valid JSON. In alpha.4 the last object won, so a fail followed by a quoted pass read as a pass.
- A waiver whose reason holds only invisible characters, such as a zero-width space, is `waiver-without-reason`. In alpha.4 it counted as a reason, and the check passed.
- In the Claude Code plugin, a law error comes back after an edit under the same law. In alpha.4 a law broken, fixed and broken again the same way within one prompt reached the agent only the first time.
- With `runner: yarn` on Yarn 1, the plugin no longer hands the agent Yarn's closing line `info Visit https://yarnpkg.com/en/docs/cli/run for documentation about this command.` with a failing check. In alpha.4 a long output could end on that line and lose its `next:` line.
- Lawcheck ends only the processes it started. In alpha.4, on Windows, it could end a process that Windows had given the id of one of its programs or rule runners after that one ended, and leave running the processes of a program whose first process had ended. On Linux and macOS a second end could hit a new process group with the same number.
- `check`, `explain`, `try` and `doctor` in a repository that git cannot read, such as one with a corrupt `.git/index`, end with `no-git`. The message gives the line git printed and the step that repairs the repository. In alpha.4 they ended with `internal`, which asks you to report a fault of Lawcheck.
- In a sparse checkout that leaves `.lawcheck/` out, `not-initialized` says that git's index lists the law, and its `next:` line gives `git sparse-checkout add .lawcheck`. In alpha.4 it said only that there was no `.lawcheck/law.yaml`.
- `lawcheck init` in a repository whose `.gitignore` names `.lawcheck` still writes the law, and now says that git ignores it, as `lawcheck doctor` and `lawcheck prime` do. In alpha.4 none of the three said that no commit carries the law.
- `lawcheck init` at the top of a repository whose only law lies in a folder below says to write `.lawcheck/law.yaml` there by hand, with `lawcheck docs first-law`. In alpha.4 `init` sent you to `doctor`, and `doctor` sent you to the folder below.
- When `.lawcheck/law.yaml` is a folder or a symbolic link to nothing, `doctor` and `check` say `law-invalid` with the cause, and `init` stops with `file-unwritable` when `.lawcheck/.gitignore` is one. In alpha.4 `doctor` sent you to `init`, and `init` sent you back.
- A rule file that is a symbolic link gets a `rule-missing-file` message that names the link and says that Lawcheck reads no rule through one. In alpha.4 the message said that the rule had neither file.
- `lawcheck explain` says `uses:  none: the file has no script block` for a `.vue` or `.svelte` file with no script, where alpha.4 printed `uses:  read as vue`. In `--json`, `uses.language` is `null` for such a file.
- The pages of `lawcheck docs` said that a file git ignores has no type. A file git tracks keeps its type and is judged even when `.gitignore` names it, and the pages now say so.
- On Windows, a review no longer stops with `EPERM` on `.lawcheck/.local/verdicts.lock` while another run frees it.
- A review that waits its 10 seconds at `.lawcheck/.local/verdicts.lock` while another Lawcheck run holds it stops with an error that says so and tells you to let that run end. In alpha.4 its `next:` line told you to make the lock writable.
- On Windows, `lawcheck explain` no longer refuses with `usage` a file name of up to 255 characters that takes more than 255 bytes in UTF-8.

### Security

- In alpha.4 and before, every line of `.lawcheck/verdicts` counted as a pass, so a pull request could add passes for its own files and CI took them as reviews. The law now takes `signers`, each with an Ed25519 public key, and under such a law a pass counts only when a signer signed it. `lawcheck check --review` signs each pass with the key in `LAWCHECK_SIGNING_KEY`, a pass no signer signed is `not-reviewed`, and a review with no signer's key stops before its first call with `not-a-signer`. With the second check of `lawcheck docs ci`, a pull request that adds a signer of its own or takes `signers` out fails. Under a law without `signers`, Lawcheck reads the file as alpha.4 does. `lawcheck docs reviewer-rules` shows how to make a key.
- The `git fetch` that the `next:` line of `base-unreachable` names runs as one command in a POSIX shell, whatever the base is called. In alpha.4 a base with `;`, `$(`, a backtick or `&` in its name gave a line that the shell read as several commands.

## [0.1.0-alpha.4] - 2026-11-23

A script rule that uses the network now gets an error from the call itself, on every Node. On Node 24, alpha.3 let the call through. On Node 25 and later, alpha.3 passed Node's refusal to the callback, the `error` event or the promise, so a rule that handled the refusal there passed. The rule runner of alpha.4 closes the network before the rule loads. A rule that connects, listens on a port, sends over UDP, looks up a name in DNS or calls `fetch` gets the error. A rule that does not catch it is `rule-crashed`, with the message `uses the network, which is closed to script rules`.

The documentation site is now at https://lawcheck.dev, and its old address redirects there. The pages of `lawcheck docs` now say that a file outside the change can stop a plain check with exit 2, with a code such as `type-overlap` or `file-unreadable`. The alpha.3 pages said that such a file never fails a plain check. `check` judges such a file as alpha.3 does.

### Before you upgrade

A script rule that uses the network now gets an error at the call, on any Node. A handler on the callback, the `error` event or the promise no longer sees it. The rule is `rule-crashed` if it does not catch that error at the call, and the check exits with code 2. Keep what the rule needs in a file of the repository, and let the rule read that file.

## [0.1.0-alpha.3] - 2026-11-22

`lawcheck docs` lists 36 pages, where alpha.2 listed 12, and groups them in five sections. The 24 new pages include an install page, a quick start, guides for Claude Code, for other coding agents, for an existing repository and for a monorepo, a reference of every command, a page of questions and an upgrade page. The twelve topics of alpha.2 keep their names and gain detail: `lawcheck docs codes` gives every code its cause, its fix and the output of a real case. In the terminal, a link to another page prints with the command that prints that page, as in `Install (lawcheck docs install)`. The pages are also a website, at https://lawcheck.dev, and `README.md` shows one law and the finding it gives on its first screen. `check`, the readers, the plugin's hooks and the reviewer's prompt work as in alpha.2: a check gives the same results, and the verdicts in `.lawcheck/verdicts` still count.

### Before you upgrade

The text list of `lawcheck docs` has a line for each section, with the topics indented under it, so a script that reads that list meets lines it did not see before. `lawcheck docs --json` lists the topics as before, under the schema `lawcheck-docs/0`, each with its `id` and `title`.

## [0.1.0-alpha.2] - 2026-11-18

Lawcheck now reads the code with Runes 1.2.0, and `check` finds uses that alpha.1 missed. It judges them against `may_use`, so a law that passed on alpha.1 can fail now. The new uses are a Python package under a folder that `pyproject.toml` or `setup.cfg` names, a Rust `mod` with `#[path]`, a Rust path to a path dependency written without `use`, a Go module wired with a relative `replace`, a Vite, webpack or Babel alias in the forms `lawcheck docs languages` lists, `vi.mock` and `jest.mock`, a relative `<script src>` in a Vue or Svelte file, a Ruby `require` of a file in the repository, and more forms in C#. A few findings of alpha.1 go away, because the code does not reach what they named: a script inside an HTML comment of a Vue or Svelte file, and a C# name that the file declares as a value. You see fewer unresolved uses. A name imported from a relative Python module (`from .m import x`) is judged as a use of the module's file, and a C or C++ system header, a Ruby constant the repository does not declare and a Java or Kotlin member type inherited from a library now leave the repository. An alias the readers cannot follow is counted as unresolved, where alpha.1 dropped it. The install takes about 34 MB more disk, because Runes now ships its grammars.

## [0.1.0-alpha.1] - 2026-11-17

The first release of Lawcheck. You write the law of your repository in `.lawcheck/law.yaml`. The law holds the types of the files, which type may use which, and the rules each type follows. `lawcheck check` gives every file its type. It runs your script rules. It sends the rules you write in Markdown to a model for review. It reads the uses in the code of twelve languages. It judges the files a change touches against a base branch. With `--full` it lists the older breaches as debt. Each finding names its file and line. The commands `init`, `explain`, `try`, `docs`, `doctor` and `prime` go with it. They start a law, show how Lawcheck reads a file, and give the law to a coding agent. The Claude Code plugin checks each file the agent edits. It sends the agent back, up to three times, while the files of its turn break the law.

Next: [Supported environments](support.md)
