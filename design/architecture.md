# Architecture

This page is for someone who changes Lawcheck's code. What the tool does for a user is in [docs/](../docs). The promises that hold for every input are in [promises.md](promises.md), and the choices not to undo are in [decisions.md](decisions.md).

Lawcheck is TypeScript on Node 24, compiled from `src/` to `dist/`. Its runtime dependencies are `yaml`, `web-tree-sitter` and `@chrisdudek/runes`, which brings the readers of the twelve languages and their grammars. `npm run build` compiles the code and copies the grammars from the installed Runes package into `dist/grammars/`.

## One run, from the command line to the result

1. `src/bin.cts` is the installed entry. It looks at Node's permission model before it imports anything of Lawcheck, because under that model every import of the tool's own modules fails. It is CommonJS, since Node 24.2 to 24.6 under the permission model cannot read `package.json`. Then it imports `src/cli.ts`.
2. `src/cli.ts` runs on the main thread. It makes `PATH` absolute, answers `SIGTERM`, `SIGINT` and `SIGHUP`, and starts the command in a worker thread (`src/work.ts`). Every git command of the worker runs here, so a signal can end it while the worker waits for its answer. Every line the worker has for the guard is written here too, and the worker goes on only once it is written, because on Windows a thread's write to a pipe can still be waiting in the thread when the tool is killed. The main thread also watches two things. A step of the run that takes more than 30 seconds ends the run as `step-too-slow`. Memory that grows past its limit ends it as `memory-too-large`. The main thread writes the result to standard output and exits with its code.
3. `src/main.ts` runs in the worker. It answers `--version` and `--help`, reads the arguments (`src/args.ts`), refuses an unsupported Node, Bun, Plug'n'Play or git (`src/environment.ts`), and calls the command. Any failure it did not expect becomes `internal`, exit 2.
4. `src/check.ts` is the command `check`. Its steps:
   - `src/setup.ts` finds the root (the folder that holds `.lawcheck/law.yaml`), reads the law (`src/core/law/parse-law.ts`) and `.lawcheck/config.yaml` (`src/config.ts`, with the settings of `src/core/settings/`), and lists the files with git (`src/files.ts`);
   - each listed file gets its type (`src/core/law/typing.ts`, with the patterns of `src/core/law/glob.ts`);
   - `src/setup.ts` takes the change: the base from `--base`, `LAWCHECK_BASE`, the variables of a CI service or `origin/HEAD`, and the files that differ from the merge base;
   - the script rules run (`src/rules.ts`). Each rule has its own Node process, `src/runner.ts`, started with `--permission` and read access to the root and to Lawcheck's folder only. `src/core/rule-answers/` checks and counts what a rule returns;
   - the readers find each file's uses of other files (`src/readers.ts`), taking what an unchanged file of Java, Kotlin, C#, Ruby or Rust declares from the reader cache in `.lawcheck/.local/readers/`, and `src/core/uses/`, with the `may_use` lists of `src/core/law/may-use.ts`, turns them into `forbidden-use` findings and unresolved uses;
   - each reviewer rule gets its state from `.lawcheck/verdicts` (`src/verdicts.ts`). With `--review`, `src/review.ts` asks the provider for what is missing, through `src/providers/`, and records each pass. The prompt, the review key and the reading of an answer are in `src/core/review/`;
   - the waivers drop the findings they cover (`src/core/waivers/waivers.ts`), and `src/core/judgement/` splits the findings into the change and the debt and picks the next step;
   - `src/lawchange.ts` notes a change that edits the law that judges it, and `src/core/law/difference.ts` says in words what differs between the two laws.
5. `src/output.ts` renders the report as text or as JSON, and escapes every character that `I-out-1` keeps out of the output. Exit 0 is a pass, 1 a failure, 2 an error.

`src/guard.ts` is a separate process. It ends the runners, program calls and temporary folders that would outlive the tool when the tool itself is killed.

## The source files

| File | What it holds |
|---|---|
| `src/bin.cts` | the installed entry and the refusal under Node's permission model |
| `src/cli.ts` | the main thread: signals, the worker, git calls, the lines for the guard, the step and memory watch, the write of the result |
| `src/work.ts` | the worker that runs one command |
| `src/main.ts` | the choice of command, the environment refusal, `internal` |
| `src/args.ts` | the arguments of every command |
| `src/environment.ts` | the supported Node and git, and the refusal of the rest |
| `src/setup.ts` | the front of a run that commands share: finding the root, loading the law, the config and the rule files, typing from disk, the change |
| `src/config.ts` | reads the files of the settings from disk |
| `src/files.ts` | the git commands: the file list, the base, the change |
| `src/limits.ts` | the memory and the processors a run may use, and the reading of a file within its limits |
| `src/rules.ts` | starts the runners and keeps the time of each call |
| `src/runner.ts` | the runner process: loads one rule after another and answers the tool's calls |
| `src/runner-trace.ts` | the runner's record of what a rule leaves for the next rule of that runner, and the ending of module URLs that keeps each rule's modules apart |
| `src/readers.ts` | the uses of each file, and the reader cache |
| `src/verdicts.ts` | `.lawcheck/verdicts`, `.lawcheck/.gitattributes`, the failure cache |
| `src/review.ts` | the state of each review, the checks before the first call, and the calls |
| `src/providers/` | one file per provider, `http.ts` for the HTTP request, `program.ts` for a program call, `env.ts` for the endpoint and the key from the environment, `index.ts` for the choice by name |
| `src/keys.ts` | the keys of a run, which Lawcheck writes as `[key]` in everything it prints or writes |
| `src/programs.ts` | finds and starts programs, and ends their process trees |
| `src/guard.ts` | the process that ends what outlives the tool |
| `src/progress.ts` | the current step of the run, shared with the main thread |
| `src/lawchange.ts` | the law of another commit, read through git, and the files of the law that a change edits |
| `src/check.ts` | the command `check` |
| `src/output.ts` | the report and the errors as text and as JSON |
| `src/init.ts`, `src/prime.ts`, `src/explain.ts`, `src/try.ts`, `src/docs.ts`, `src/doctor.ts` | the other commands |

The first files of `src/core/` hold code that reads no disk, starts no process and looks at no clock:

| File | What it holds |
|---|---|
| `src/core/text/lines.ts` | bytes as text, lines, and the test for a binary file |
| `src/core/text/names.ts` | file names as bytes, and their escaped form in the output |
| `src/core/text/near.ts` | the known name nearest to a misspelled one |
| `src/core/text/escapes.ts` | the characters that no output holds, and their escapes |
| `src/core/text/numbers.ts`, `src/core/text/order.ts` | counts, sizes and plurals in words, and the order of paths |
| `src/core/report/codes.ts` | the table of the codes: the kind of each, its why and its next step |
| `src/core/report/shapes.ts`, `src/core/report/sorting.ts` | what an error, a finding and a report hold, and the order they are listed in |
| `src/core/report/errors.ts` | the errors that end a run, and the words for a file that cannot be read |
| `src/core/report/limits.ts` | the limits of a run as numbers |
| `src/core/report/paths.ts` | the paths under `.lawcheck/` |
| `src/core/law/law.ts`, `src/core/law/keys.ts` | what a law holds, and the keys it may have |
| `src/core/law/nodes.ts` | the nodes of a YAML file, which the law and the config share |
| `src/core/law/parse-law.ts`, `src/core/law/law-nodes.ts`, `src/core/law/read-rules.ts`, `src/core/law/read-types.ts` | reads and validates `law.yaml`: the top of the law, its values, its rules and its types |
| `src/core/law/glob.ts` | the patterns, matched in time linear in the path |
| `src/core/law/typing.ts` | the type of each file |
| `src/core/law/rule-files.ts` | the rule files the law names, and whether each rule is a script or a reviewer rule |
| `src/core/law/may-use.ts` | the `may_use` list in force for a type |
| `src/core/law/difference.ts` | what differs between two laws, in words |
| `src/core/settings/settings.ts` | what the settings hold: the providers, the keys, their variables and the defaults |
| `src/core/settings/runners.ts` | the `runner` setting and the command each runner starts |
| `src/core/settings/read-config.ts`, `src/core/settings/values.ts` | the entries of one config file, and their values |
| `src/core/settings/layers.ts`, `src/core/settings/reviewer.ts` | the variables over `config.local.yaml` over `config.yaml`, and the check of the values in force |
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

`.lawcheck/law.yaml` draws the folders the code moves to: `core`, `output`, `adapters`, `steps`, `commands`, `protocol`, `runner`, `guard` and `parser` under `src/`, with a type for each folder of `core`, `adapters` and `steps`. The files that lie in `src/` itself and in `src/providers/` have not moved yet, and the law names each of them ([decision 160](decisions.md#160-lawchecks-repository-keeps-its-own-law)).

## The plugin

The Claude Code plugin lives in `plugin/`, and `.claude-plugin/marketplace.json` publishes it. It ships without the tool and starts the `lawcheck` that the repository's `runner` setting names. `plugin/hooks/hooks.json` maps four events to `plugin/hooks/lawcheck-hook.mjs`:

- at the session start, the hook gives the agent the output of `lawcheck prime`;
- when the user sends a prompt, it records the state of the turn;
- after `Write`, `Edit` or `NotebookEdit`, it runs `lawcheck check ./<file>` and hands a breach to the agent;
- before the agent finishes, it runs `lawcheck check` on the files that changed in the turn and sends the agent back, at most three times, while they break the law.

`snapshot.mjs` lists the files of a turn with git, `turn.mjs` finds the waivers and the files of the law that a turn added or changed and writes the message about them, `state.mjs` keeps the state of a session, `start.mjs` finds and starts programs, `fit.mjs` cuts a text to the size Claude Code takes, and `names.mjs` holds its own copy of the file name escapes of `src/core/text/names.ts`.

## The tests

`npm test` runs the commit set: the unit, acceptance, contract and guard tests, the properties, security and limits tests, and the environments tests. The nightly set adds longer runs of the same layers, the shipped deadlines and the sabotage list. [tests/README.md](../tests/README.md) describes the layers, the labels in test names, and the rules of the suite guard.
