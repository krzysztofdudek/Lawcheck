# Architecture

This page is for someone who changes Lawcheck's code. What the tool does for a user is in [docs/](../docs). The promises that hold for every input are in [promises.md](promises.md), and the choices not to undo are in [decisions.md](decisions.md).

Lawcheck is TypeScript on Node 24, compiled from `src/` to `dist/`. Its runtime dependencies are `yaml`, `web-tree-sitter` and `@chrisdudek/runes`, which brings the readers of the seventeen languages and their grammars. `npm run build` compiles the code and copies the grammars from the installed Runes package into `dist/grammars/`.

## One run, from the command line to the result

1. `src/bin.cts` is the installed entry. It looks at Node's permission model before it imports anything of Lawcheck, because under that model every import of the tool's own modules fails. It is CommonJS, since Node 24.2 to 24.6 under the permission model cannot read `package.json`. Then it imports `src/cli.ts`.
2. `src/cli.ts` runs on the main thread. It makes `PATH` absolute, answers `SIGTERM`, `SIGINT` and `SIGHUP`, and starts the command in a worker thread (`src/work.ts`). Every git command of the worker runs here, so a signal can end it while the worker waits for its answer. Every line the worker has for the guard is written here too, and the worker goes on only once it is written, because on Windows a thread's write to a pipe can still be waiting in the thread when the tool is killed. The main thread also watches two things (`src/watches.ts`). A step of the run that takes more than 30 seconds ends the run as `step-too-slow`. Memory that grows past its limit ends it as `memory-too-large`. The main thread writes the result to standard output, ends the worker, sets the result's code, and ends once nothing holds it any more (`src/run-ending.ts`). It calls `process.exit` only when something else still holds the process a second later ([decision 254](decisions.md#254-a-run-ends-by-itself-and-does-not-call-processexit)).
3. `src/main.ts` runs in the worker. It hands the real doors, the keys, the Node of the run and the version to `src/app/run.ts`, which is the whole run without its process: it returns the exit code and the output, writes neither, and keeps nothing for the next call. It answers `--version` and `--help`, reads the arguments (`src/steps/opening/args.ts`), refuses an unsupported Node, Bun, Plug'n'Play or git (`src/steps/opening/environment.ts`), and calls the command. Any failure it did not expect becomes `internal`, exit 2.
4. `src/commands/check/check.ts` is the command `check`. Its steps:
   - `src/steps/opening/open-law.ts` finds the root (the folder that holds `.lawcheck/law.yaml`), reads the law (`src/core/law/parse-law.ts`) and `.lawcheck/config.yaml` (`src/adapters/disk/settings-files.ts`, with the settings of `src/core/settings/`), and lists the files with git (`src/adapters/git/`);
   - each listed file gets its type (`src/core/law/typing.ts`, with the patterns of `src/core/law/glob.ts`). Its first bytes tell a binary file, and it is read whole only where a type on its way has a `content` pattern;
   - `src/steps/opening/change.ts` takes the change: the base from `--base`, `LAWCHECK_BASE`, the variables of a CI service, `base` in the settings or `origin/HEAD`, and the files that differ from the merge base;
   - each rule about the whole project runs once (`src/steps/running/project-rules.ts`). Then the files are judged in portions, and the next four points happen once for each portion;
   - the script rules run (`src/steps/running/portion/script-rules.ts`, through `src/adapters/rule-host/`). They share a few Node processes, the runners (`src/runner/runner.ts`). A runner takes one whole rule after another, and more runners start while rules still wait ([decision 230](decisions.md#230-the-script-rules-of-a-check-go-through-few-runners-one-whole-rule-after-another)). A runner is started with `--permission` and read access to the root and to Lawcheck's folder only. `src/core/rule-answers/` checks and counts what a rule returns;
   - the readers find each file's uses of other files (`src/steps/running/portion/uses.ts`, through `src/adapters/readers/`), taking what an unchanged file of Java, Kotlin, C#, Ruby, Rust or Swift declares from the reader cache in `.lawcheck/.local/readers/`, and `src/core/uses/`, with the `may_use` lists of `src/core/law/may-use.ts`, turns them into `forbidden-use` findings and unresolved uses;
   - the waivers of the files are read (`src/core/waivers/waivers.ts`);
   - each reviewer rule gets its state for each file from `.lawcheck/verdicts` and the failure cache (`src/adapters/verdicts/`);
   - after the last portion, with `--review`, `src/steps/running/review-ask.ts` asks the provider for what is missing, through `src/adapters/providers/`, and records each pass. The prompt, the review key and the reading of an answer are in `src/core/review/`;
   - `src/core/judgement/` drops the findings the waivers cover, splits the rest into the change and the debt and picks the next step. A finding that the file already had at the base goes to the debt (`src/commands/check/old.ts`);
   - `src/steps/opening/law-changes.ts` notes a change that edits the law that judges it, and `src/core/law/difference.ts` says in words what differs between the two laws.
5. `src/output/check.ts` renders the report as text or as JSON, and `src/output/safe.ts` escapes every character that `I-out-1` keeps out of the output. Exit 0 is a pass, 1 a failure, 2 an error.

`src/guard/guard.ts` is a separate process. It ends the runners, program calls and temporary folders that would outlive the tool when the tool itself is killed. On Windows it ends a process only when the times of making tell that the tool started it, or that it descends from one the tool started (decision 239).

## The source files

| File | What it holds |
|---|---|
| `src/bin.cts` | the installed entry and the refusal under Node's permission model |
| `src/cli.ts` | the main thread: it answers the signals, starts the worker, runs the git calls and writes the lines for the guard |
| `src/watches.ts`, `src/memory-error.ts` | the watch on the time of a step and on the memory of the run, and the error of a run that outgrew its memory |
| `src/run-ending.ts` | the write of the one result, and the exit |
| `src/work.ts` | the worker that runs one command |
| `src/main.ts` | the call of `src/app/run.ts` with what is real: the doors, the keys, the Node of the run and the version |
| `src/runtime.ts` | what the process says of the Node that runs it |
| `src/keys.ts` | the keys of the one run of a thread |
| `src/thread.ts` | what a thread of the tool holds once: the record of the step, what must not outlive the tool, and the real doors |

`src/app/` composes a run. It imports no adapter, so the program and a test call one function and differ in what they hand it:

| File | What it holds |
|---|---|
| `src/app/run.ts` | the choice of command, the environment refusal, `internal`, and the output with its keys hidden and its characters escaped |
| `src/app/keys.ts` | the environment of a run and its keys, which Lawcheck writes as `[key]` in everything it prints or writes |

Two runs in one process share nothing when each has its own `Keys` and its own call of `openDoors`. Four things stay with the caller. It makes the entries of `PATH` absolute, as `src/cli.ts` does. It writes the lines that `warn` and `print` give it: it escapes their characters, and it hides the keys in those of `print`. It ends the lifetime it handed in. And the temporary folder comes from the process, so two runs that need different ones take turns.

`src/commands/` has a folder for each command. A command takes its arguments and a context, calls the steps in order, and returns an exit code and text. No command imports another, and none imports an adapter: it reaches the disk, git, the clock and the rest through the doors in its context:

| File | What it holds |
|---|---|
| `src/commands/check/check.ts` | the command `check`: the order of its steps, and the findings each of them gives |
| `src/commands/check/options.ts`, `src/commands/check/front.ts` | its options with the commands its next steps name, and the law and the files it opens |
| `src/commands/check/old.ts` | the old findings of the changed files, moved to the debt |
| `src/commands/check/results.ts` | the lines of `--tap`: each rule and code, and why one judged no file |
| `src/commands/check/notes.ts`, `src/commands/check/answer.ts` | the notes of the report, and the report as text, as JSON and as the SARIF file |
| `src/commands/explain/explain.ts` | the command `explain`, and its answer for a file that is there |
| `src/commands/explain/typed.ts`, `src/commands/explain/untyped.ts`, `src/commands/explain/absent.ts` | what it says of the type of a file, of a file with no type, and of a path with no file |
| `src/commands/explain/law.ts`, `src/commands/explain/companions.ts`, `src/commands/explain/tree.ts` | its answers for a folder, a type and a rule, the companion files of a file, and the syntax tree |
| `src/commands/try/try.ts`, `src/commands/try/options.ts`, `src/commands/try/targets.ts` | the command `try`, its options, and the rule and the files it runs on |
| `src/commands/try/script.ts`, `src/commands/try/reviewer.ts` | the runs of a script rule and of a reviewer rule |
| `src/commands/doctor/doctor.ts`, `src/commands/doctor/rows.ts` | the command `doctor` with the order of its checks, and what a check takes and gives |
| `src/commands/doctor/environment.ts`, `src/commands/doctor/law.ts`, `src/commands/doctor/change.ts`, `src/commands/doctor/readers.ts`, `src/commands/doctor/reviewer.ts` | the checks of Node and git, of the law and the settings, of the change, of the readers and of the reviewer |
| `src/commands/init/init.ts`, `src/commands/init/law-text.ts` | the command `init`, and the law it writes |
| `src/commands/prime/prime.ts`, `src/commands/docs/docs.ts` | the commands `prime` and `docs` |
| `src/commands/guard/guard.ts`, `src/commands/guard/hooks.ts`, `src/commands/guard/ci.ts` | the command `guard`, the hook it writes or refuses, and the job |
| `src/commands/guard/repository.ts` | the base and the start of Lawcheck they use |
| `src/commands/doctor/guards.ts` | the check of what runs `lawcheck check` by itself |

The first files of `src/core/` hold code that reads no disk, starts no process and looks at no clock:

| File | What it holds |
|---|---|
| `src/core/text/lines.ts` | bytes as text, lines, and the test for a binary file |
| `src/core/text/names.ts` | file names as bytes, and their escaped form in the output |
| `src/core/text/near.ts` | the known name nearest to a misspelled one |
| `src/core/text/escapes.ts` | the characters that no output holds, and their escapes |
| `src/core/text/numbers.ts`, `src/core/text/order.ts` | counts, sizes and plurals in words, and the order of paths |
| `src/core/text/present.ts` | a value the code knows to be there, or an error when it is missing |
| `src/core/report/codes.ts` | the table of the codes: the kind of each, its why and its next step |
| `src/core/report/shapes.ts`, `src/core/report/sorting.ts` | what an error, a finding and a report hold, and the order they are listed in |
| `src/core/report/errors.ts` | the errors that end a run, and the words for a file that cannot be read |
| `src/core/report/next-steps.ts` | the next steps that end in another command, and those that ask the user to raise a setting |
| `src/core/report/limits.ts` | the limits of a run as numbers |
| `src/core/report/paths.ts` | the paths under `.lawcheck/` |
| `src/core/law/law.ts`, `src/core/law/keys.ts` | what a law holds, and the keys it may have |
| `src/core/law/nodes.ts` | the nodes of a YAML file, which the law and the config share |
| `src/core/law/parse-law.ts`, `src/core/law/law-nodes.ts`, `src/core/law/read-rules.ts`, `src/core/law/read-types.ts` | reads and validates `law.yaml`: the top of the law, its values, its rules and its types |
| `src/core/law/glob.ts` | the patterns, matched in time linear in the path |
| `src/core/law/languages.ts` | the ids that `language` takes, which are those of the readers ([decision 250](decisions.md#250-a-type-may-name-the-language-of-files-whose-name-does-not-show-it)) |
| `src/core/law/typing.ts` | the type of each file; a typed file has no text |
| `src/core/law/rule-files.ts` | the rule files the law names, and whether each rule is a script or a reviewer rule |
| `src/core/law/may-use.ts` | the `may_use` list in force for a type |
| `src/core/law/difference.ts` | what differs between two laws, in words |
| `src/core/settings/settings.ts` | what the settings hold: the providers, the keys, their variables and the defaults |
| `src/core/settings/runners.ts` | the `runner` setting and the command each runner starts |
| `src/core/settings/read-config.ts`, `src/core/settings/values.ts` | the entries of one config file, and their values |
| `src/core/settings/layers.ts`, `src/core/settings/reviewer.ts` | the variables over `config.local.yaml` over `config.yaml`, and the check of the values in force |
| `src/core/settings/names.ts` | the reviewers of `reviewers`: their layers by name, the default, and the address and key that go to each (decision 279) |
| `src/core/uses/use.ts` | what a use is |
| `src/core/uses/judge-uses.ts`, `src/core/uses/not-read.ts` | the findings and unresolved uses that `may_use` gives, and the files whose uses are not read |
| `src/core/waivers/waivers.ts` | the waiver comments, the findings they cover, and the waivers a change adds |
| `src/core/rule-answers/shapes.ts`, `src/core/rule-answers/validate.ts` | what a run of a script rule gives, and the check of what the rule returned |
| `src/core/rule-answers/budget.ts` | the findings of a run, counted up to their limit |
| `src/core/rule-answers/outcome-error.ts` | the error of a rule that crashed, ran too long or did not start |
| `src/core/review/prompt.ts`, `src/core/review/review-key.ts` | the prompt a reviewer gets, and the key of its verdict |
| `src/core/review/answer.ts`, `src/core/review/spans.ts` | the verdict in a reviewer's answer, and the JSON objects in its text |
| `src/core/review/provider.ts` | what every provider offers |
| `src/core/review/masking.ts` | a text with each given key written as `[key]` |
| `src/core/judgement/judge.ts` | the report, made from what a run judged and what it found |
| `src/core/judgement/next.ts` | the findings that block, and the next step of the report |
| `src/core/judgement/old-findings.ts`, `src/core/judgement/moved-files.ts`, `src/core/judgement/new-lines.ts` | which findings of a file its old text had, which added file is a deleted one that moved, and which lines the old text did not have ([decision 246](decisions.md#246-a-finding-the-change-did-not-bring-does-not-block)) |
| `src/core/judgement/settle.ts` | which findings need the old text, and the report with the old ones in the debt |

`src/core/doors/` declares each door to the outside that a thread hands to the steps: what it offers, the shapes that pass through it, and the errors it throws. It does nothing itself:

| File | What it holds |
|---|---|
| `src/core/doors/git.ts`, `src/core/doors/disk.ts` | the doors to git and to the disk, and their errors |
| `src/core/doors/machine.ts` | the door to the machine: its system, its memory, the clock and a wait; and the record of the step |
| `src/core/doors/readers.ts`, `src/core/doors/rules.ts` | the doors to the readers and to the runners of script rules |
| `src/core/doors/verdicts.ts`, `src/core/doors/providers.ts`, `src/core/doors/own-files.ts` | the doors to `.lawcheck/verdicts`, to the providers, and to Lawcheck's own files |

`src/output/` lays out what every command prints, as text and as JSON. A command gathers the facts and passes them in with the function that masks the reviewer's keys:

| File | What it holds |
|---|---|
| `src/output/safe.ts` | a text with its keys masked and its characters escaped, and the JSON document of a command |
| `src/output/check.ts`, `src/output/check-notes.ts` | the report of `check`, and its lines on a changed law and on added waivers |
| `src/output/sarif.ts` | the report as a SARIF log |
| `src/output/tap.ts` | the report as TAP, one result for each rule |
| `src/output/errors.ts`, `src/output/next.ts` | the errors that end a run, also as the bail out of TAP, and their next step for the command that ran |
| `src/output/explain-file.ts`, `src/output/explain-law.ts`, `src/output/explain-tree.ts` | what `explain` says of a file, of a folder, a type or a rule, and of a syntax tree |
| `src/output/try.ts`, `src/output/doctor.ts`, `src/output/init.ts`, `src/output/docs.ts` | what each of these commands prints |
| `src/output/prime.ts` | the primer: how to work, what is the user's, and the count of types and rules |
| `src/output/usage.ts` | the usage of every command |

The runner, the guard and the thread that parses are programs of their own, and what crosses between them and the tool is a message of `src/protocol/`:

| File | What it holds |
|---|---|
| `src/runner/runner.ts` | the runner process: loads one rule after another and answers the tool's calls |
| `src/runner/trace.ts` | the runner's record of what a rule leaves for the next rule of that runner, and the ending of module URLs that keeps each rule's modules apart |
| `src/runner/reads.ts` | whether a rule had a way to read files of its own, what it reached and by which module |
| `src/runner/network.ts`, `src/runner/imports.ts` | the functions of Node that the runner closes, and the import that led to a module Node cannot find |
| `src/runner/pending.ts` | the timers, requests and waits that a call leaves behind |
| `src/runner/asks.ts`, `src/runner/returned.ts`, `src/runner/error-text.ts` | what a rule asks the tool for, the size of what it returned, and its error as text |
| `src/guard/guard.ts`, `src/guard/records.ts` | the process that ends what outlives the tool, and what the tool told it |
| `src/parser/parse-thread.ts`, `src/parser/tree.ts`, `src/parser/found-in.ts` | the thread that parses a file, the flat tree it gives, and the names and uses it finds in one parse |
| `src/protocol/runner-messages.ts`, `src/protocol/flat-tree.ts` | the messages between the tool and a runner, and the layout of a tree in one of them |
| `src/protocol/guard-lines.ts` | the lines the tool writes to the guard |
| `src/protocol/git-requests.ts`, `src/protocol/command-thread.ts`, `src/protocol/parse-thread.ts` | the messages between the threads of the tool |
| `src/protocol/progress-layout.ts` | the layout of the memory that holds the current step of the run |

`src/adapters/` has a folder for each thing outside the process. Only the adapters and the programs read the clock or the system, and the `door.ts` of a folder builds its door:

| File | What it holds |
|---|---|
| `src/adapters/open-doors.ts` | opens every real door for one run |
| `src/adapters/own-files/package.ts` | the paths of Lawcheck's own programs and grammars, its docs, and its version |
| `src/adapters/machine/capacity.ts` | the processors and the memory a run may use |
| `src/adapters/machine/step-record.ts` | the current step of the run, shared with the main thread |
| `src/adapters/disk/read-file.ts`, `src/adapters/disk/once-reader.ts` | reads one file within its limits, and the files of a run: the first look at a file keeps its size and its times, and a later look that finds others throws `FileChanged` |
| `src/adapters/disk/settings-files.ts` | reads the files of the settings |
| `src/adapters/disk/places.ts` | what lies at a path |
| `src/adapters/disk/new-file.ts` | makes a folder, and writes a file that may or may not be there yet |
| `src/adapters/disk/rule-copy.ts` | writes the copy of the rules that `--law-from`, `--law` and `--rule-file` load, and removes it |
| `src/adapters/disk/folder-files.ts` | what a folder the user names holds, with nothing read through a symbolic link |
| `src/adapters/processes/find-program.ts`, `src/adapters/processes/start-program.ts`, `src/adapters/processes/run-program.ts` | finds a program on `PATH`, starts it, and runs a git command to its end |
| `src/adapters/processes/runner-program.ts`, `src/adapters/processes/guard-process.ts` | starts the runner and the guard |
| `src/adapters/processes/marked-processes.ts` | finds the processes that inherited the mark of a program call |
| `src/adapters/processes/lifetime.ts` | what a run started or made and must not leave behind |
| `src/adapters/processes/end-program.ts`, `src/adapters/processes/process-table.ts`, `src/adapters/processes/process-lists.ts` | ends a process tree, and finds one in the process list of Windows |
| `src/adapters/git/git.ts`, `src/adapters/git/channel.ts` | one git command, and both ends of its channel between the threads |
| `src/adapters/git/questions.ts`, `src/adapters/git/change.ts`, `src/adapters/git/nested.ts`, `src/adapters/git/links.ts` | the file list and the base, the change, the repositories inside the work tree, and the tracked links |
| `src/adapters/git/index-copy.ts` | the copy of git's index that the change is read through, so the real index is never written |
| `src/adapters/git/blobs.ts`, `src/adapters/git/converted.ts` | the files of a commit and their text, and which of them git keeps in another form |
| `src/adapters/git/next-steps.ts` | the git commands a next step gives the user |
| `src/adapters/rule-host/rule-host.ts`, `src/adapters/rule-host/rule-run.ts`, `src/adapters/rule-host/runners.ts` | shares the runners between the rules, drives one rule in a runner, and starts and ends the runners |
| `src/adapters/rule-host/clock.ts` | the time of each call |
| `src/adapters/rule-host/root.ts` | whether a runner can take the root, and the links that lead out of it |
| `src/adapters/rule-host/copy-of-rules.ts` | the rules of another commit, named by their place in it |
| `src/adapters/readers/choose-reader.ts`, `src/adapters/readers/grammars.ts`, `src/adapters/readers/runes.ts` | the reader of a file, the grammars, and what Lawcheck takes from Runes |
| `src/adapters/readers/read-uses.ts` | the uses of the files a run judges: `parse-plan.ts` says which files are parsed, `extraction.ts` parses them, `resolution.ts` finds the file each use reaches |
| `src/adapters/readers/declared-cache.ts` | the reader cache |
| `src/adapters/readers/read-in-part.ts` | whether a file whose uses are read can name others that are not: the Swift files no `Package.swift` places, and the scripts and styles inside a page |
| `src/adapters/readers/rule-reads.ts` | the trees and the uses the script rules ask for: `tree-reads.ts` with the trees that `kept-trees.ts` keeps, `uses-reads.ts`, and `threads.ts` with the threads of `parse-pool.ts` and `own-thread.ts`. `rule-asks.ts` says what the reads of a run share, `turns.ts` lets one read in at a time, and `collect-garbage.ts` frees what was given back |
| `src/adapters/readers/whole-tree.ts` | the whole syntax tree of one file, which `explain --tree` prints |
| `src/adapters/readers/owners.ts`, `src/adapters/readers/unreadable.ts`, `src/adapters/readers/own-line.ts` | the type of each file a use reaches, the failures of a read, and the lines as Lawcheck counts them |
| `src/adapters/verdicts/passes.ts`, `src/adapters/verdicts/lines.ts`, `src/adapters/verdicts/signatures.ts` | reads the passes of `.lawcheck/verdicts`, the form of its lines, and their signatures |
| `src/adapters/verdicts/writer.ts`, `src/adapters/verdicts/lock.ts`, `src/adapters/verdicts/local-folder.ts` | adds a pass to `.lawcheck/verdicts` and the merge line to `.lawcheck/.gitattributes`, under a lock in `.lawcheck/.local` |
| `src/adapters/verdicts/failures.ts`, `src/adapters/verdicts/errors.ts` | the failure cache, and the errors of reading and writing |
| `src/adapters/providers/index.ts` | the choice of a provider by name; each provider has a file of its own beside it |
| `src/adapters/providers/antigravity-cli.ts` | the reviewer `agy`: the agent and the settings that leave it no tool, and the refusal of a tool step |
| `src/adapters/providers/http.ts`, `src/adapters/providers/env.ts` | the HTTP request, and the endpoint and the key from the environment |
| `src/adapters/providers/program.ts`, `src/adapters/providers/program-call.ts` | a provider that is a program, and one call of it |
| `src/adapters/providers/program-environment.ts`, `src/adapters/providers/program-answer.ts` | the variables a program gets, and what its output says |

`src/steps/` holds the steps of a run that commands share. A step imports no adapter and reads no clock: it takes the doors it needs as an argument. `src/steps/opening/` opens the run:

| File | What it holds |
|---|---|
| `src/steps/opening/open-law.ts` | the root, the law, the settings and the rule files of a run, from the work tree, the commit `--law-from` names, or what `--law` and `--rule-file` name |
| `src/steps/opening/folder-law.ts` | the law and the rules of the folder that `--law` names, in the shape `commit-law.ts` gives for a commit, and the names its errors have |
| `src/steps/opening/file-rule.ts` | the rule that `--rule-file` names, beside the `lib/` of the law that judges |
| `src/steps/opening/root.ts` | the folder that holds the law, and the errors of a place with no law or no git |
| `src/steps/opening/guards.ts` | the hooks and the CI files that run `lawcheck check`, and where one could go |
| `src/core/settings/hook-texts.ts`, `src/core/settings/job-texts.ts` | the hooks, the lines to paste, the workflow and the jobs that `lawcheck guard` writes and prints |
| `src/core/settings/known-lines.ts`, `src/core/settings/guard-shapes.ts` | whether a hook or a CI file is one of the known shapes that run the check |
| `src/steps/opening/work-law.ts`, `src/steps/opening/configured.ts`, `src/steps/opening/work-files.ts` | the law, the settings, and the files of the work tree with their types |
| `src/steps/opening/commit-law.ts`, `src/steps/opening/commit-rules.ts` | the law of a commit, what the change may not bring under it, and the copy its rules load from |
| `src/steps/opening/change.ts`, `src/steps/opening/ci.ts` | the base and the files of the change, and the base a CI service names |
| `src/steps/opening/law-changes.ts` | what the change does to the law |
| `src/steps/opening/args.ts`, `src/steps/opening/targets.ts`, `src/steps/opening/other-repositories.ts` | the arguments of every command, the files they name, and those that lie in another repository |
| `src/steps/opening/environment.ts` | the supported Node and git, and the refusal of the rest |
| `src/steps/opening/named-path.ts`, `src/steps/opening/given-file.ts` | the one path a command is given, what lies at it, and the write of a file the user names |
| `src/steps/opening/first-law.ts`, `src/steps/opening/own-page.ts` | the room for a first law and its files, and a page of the docs |
| `src/steps/opening/run-tools.ts` | what a step of a run takes from its thread: the doors to the outside, the environment and the keys |

`src/steps/running/` runs the rules, reads the uses and asks the reviewer. Every step spends one budget of findings, so the order in which `check` takes them decides which file `too-many-findings` names:

| File | What it holds |
|---|---|
| `src/steps/running/command.ts` | what every command takes and gives |
| `src/steps/running/script-guard.ts` | the guard of the root and of the time the rules of a run share |
| `src/steps/running/untyped.ts` | the files with no type |
| `src/steps/running/project-rules.ts` | the one run of each rule about the whole project, before the first portion, which reads, answers and lets go of one file at a time ([decision 247](decisions.md#247-a-rule-about-the-whole-project-says-so-in-the-law)) |
| `src/steps/running/rules-copy.ts` | the rules of the commit that `--law-from` names, copied for the run |
| `src/steps/running/tree.ts`, `src/steps/running/readers-tried.ts` | the syntax tree of one file, and the trial of the grammars and the readers that `doctor` makes |
| `src/steps/running/review-passes.ts` | the recorded passes the state of each review is read from |
| `src/steps/running/review-ask.ts`, `src/steps/running/review-signer.ts`, `src/steps/running/review-calls.ts` | the checks before the first call, the signer of the passes, and the calls |
| `src/steps/running/provider.ts`, `src/steps/running/running-tools.ts`, `src/steps/running/stopped.ts` | the provider in force, the door to the runners a step takes from its thread, and the errors of a run that a step ended |

`src/steps/running/portion/` holds what a run does with one portion of its files. These steps alone hold the text of a file, and they use no step of the whole run. The command calls them in order (`judgePortion` in `src/commands/check/check.ts`) and gives back no text. A run of several portions takes them once for each:

| File | What it holds |
|---|---|
| `src/steps/running/portion/texts.ts` | the cut into portions: the next files with their texts, as many as fit, read from the source of texts it is handed |
| `src/steps/running/portion/faults.ts` | the faults of every portion, and which of them the run reports |
| `src/steps/running/portion/script-rules.ts`, `src/steps/running/portion/script-view.ts` | the script rules, and what each rule sees of the repository |
| `src/steps/running/portion/companions.ts` | the companion files of each reviewer rule |
| `src/steps/running/portion/uses.ts`, `src/steps/running/portion/waivers-read.ts` | the uses of the files judged, and the waivers with those the change adds |
| `src/steps/running/portion/review-state.ts` | the state of each review, and the prompt, which is built when it is sent, from the files read again |
| `src/steps/running/portion/spending.ts` | the budget of findings that the steps share |
| `src/steps/running/portion/old-judged.ts` | the old texts of the files in which something was found, judged after the last portion in portions of their own ([decision 246](decisions.md#246-a-finding-the-change-did-not-bring-does-not-block)) |
| `src/steps/running/portion/old-texts.ts`, `src/steps/running/portion/old-state.ts` | the files as the base had them: their texts, their types, the moved ones, and what a rule sees of them |
| `src/steps/running/portion/old-rules.ts` | the script rules on the old texts, in runners of their own, and what cannot be compared |

A check judges its files in portions of 8 MiB, so what it holds of their texts, trees and uses does not grow with the repository ([decision 245](decisions.md#245-a-run-judges-its-files-in-portions)). `try`, `explain --rule` and `doctor` go through the same portions. This table says what each module does for it:

| Module | What it does | What it keeps |
|---|---|---|
| `src/steps/running/portion/texts.ts` | cuts a list of typed files by the size the first look at each found | nothing |
| `src/core/doors/readers.ts` | gives one reader for one state of the repository, which lets go of what it read for a portion | what `run-names.ts` holds |
| `src/adapters/readers/run-names.ts` | holds the names a language declares, read once, before the first portion that needs them | the declared names and the globals, for the run |
| `src/adapters/readers/founds.ts` | holds what the parses of a portion found beside the trees, as bytes, until the uses of each file are resolved | the names and uses of the portion, before they are resolved |
| `src/adapters/readers/extraction.ts`, `src/adapters/readers/read-uses.ts` | take what was found, or have it read, and resolve the uses file by file, once for the rules and for `may_use` | the resolved uses of the portion |
| `src/adapters/readers/own-thread.ts` | reads one file in a thread that ends with it: a file over 8 MiB, or one that takes the pool too much time or memory. The pool's threads end before a file over 8 MiB | nothing |
| `src/parser/`, `src/protocol/parse-thread.ts` | one parse gives what the job asks for: the tree, the uses, the names | the grammars of the thread |
| `src/core/doors/rules.ts`, `src/adapters/rule-host/` | gives the runners of a run, which judge one portion after another, and its 600 seconds | the runners, for the run |
| `src/adapters/machine/step-record.ts`, `src/protocol/progress-layout.ts` | carry the limit of memory from the settings to the thread that watches | one number |
| `src/core/settings/` | the setting `memory`, beside `reviewer`, `runner` and `base` | nothing |
| `src/core/uses/not-read.ts` | the endings of documents and data files | nothing |

Three things stay as they are when a run has several portions. The error a run reports is the one of the earliest step, whichever portion met it, and after a fault of the rules the later portions still run their rules, so every rule that crashes is named. The 600 seconds count only while rules run. The count of findings that ends a run, and its exit, do not depend on the portions; which file `too-many-findings` names can.

`.lawcheck/law.yaml` has a type for each of these folders: `app`, `command`, `step`, `adapter`, `output`, `core`, `protocol`, `runner`, `guard` and `parser`, and the type `tool` for the files that lie in `src/` itself. Folders inside `core`, `adapters` and `steps` have types of their own, `src/steps/running/portion/` among them, and so has the file that opens the doors. The type `app` may use no adapter, and the type `tool` may use no command, so there is one composition. The type `source` takes all of `src/` with the one pattern `src/**`, so its script rules hold on every file there ([decision 160](decisions.md#160-lawchecks-repository-keeps-its-own-law)).

## The plugin

The Claude Code plugin lives in `plugin/`, and `.claude-plugin/marketplace.json` publishes it as it stands at the tag of the last release ([decision 242](decisions.md#242-the-marketplace-names-the-plugin-of-the-last-release-by-its-tag)). It ships without the tool and starts the `lawcheck` that the repository's `runner` setting names. It has one hook: `plugin/hooks/hooks.json` maps the session start to `plugin/hooks/lawcheck-hook.mjs`, which hands the agent the output of `lawcheck prime`. `codex.json` and `copilot.json` beside it map the same event in Codex and in Copilot CLI, and `plugin/hooks.json` at the root maps it in Antigravity CLI ([decision 280](decisions.md#280-antigravity-cli-is-a-reviewer-that-is-offered-no-tool-and-a-plugin)). It has one skill, `plugin/skills/setup/`, which writes a first law with the user ([decision 255](decisions.md#255-the-setup-skill-writes-the-first-law-and-nothing-else)). The plugin checks no file and keeps none; the gate of the repository judges the code ([decision 243](decisions.md#243-the-plugin-has-one-hook-the-session-start-and-the-gate-of-the-repository-checks-the-code)).

`.lawcheck/law.yaml` has two types for its code. `plugin-program` is the program that the agent starts: it reads the arguments and the input, and prints one answer. `plugin-part` is every folder below `plugin/hooks/`, and no part may use the program:

| File | What it holds |
|---|---|
| `lib/session-start.mjs` | the answer to a session start: the primer, or the text that stands in for it |
| `lib/hosts.mjs` | what differs between the agents, and the folder the session runs in |
| `lib/repository.mjs` | the root of the law, and the command that starts Lawcheck there |
| `lib/lawcheck.mjs`, `lib/call.mjs`, `lib/deadline.mjs` | the run of `lawcheck prime`, and its end at the deadline or at a signal |
| `lib/programs.mjs` | how a program is found, started and ended on each system |
| `lib/messages.mjs`, `lib/fit.mjs`, `lib/text.mjs` | the texts, their size, and their characters |

The plugin shares no code with the tool, so `programs.mjs`, `repository.mjs`, `messages.mjs` and `text.mjs` hold copies of small pieces of it. Test 1520 lists each copy and holds it equal to the tool's.

## The tests

`npm test` runs the commit set: the unit, acceptance, contract and guard tests, the properties, security and limits tests, and the environments tests. The nightly set adds longer runs of the same layers, the shipped deadlines and the sabotage list. A release needs one green run of `.github/workflows/release-gate.yml` on its commit: `tests/release/parts.ts` lists what that run holds, and `tests/release/gate.ts` judges it. [tests/README.md](../tests/README.md) describes the layers, the labels in test names, and the rules of the suite guard.
