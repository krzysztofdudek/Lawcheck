# Tests

Every command below runs inside the dev container, except `node tests/live/run.ts`, which needs Claude Code on the host. `npm test` needs no network and no key.

## Running them

| Command | What it runs |
|---|---|
| `npm test` | builds, then runs the commit set: the tests CI runs on every push |
| `npm run t -- <file or test id>` | the tests of the files you name, or of the source files you changed; `tests/map.json` maps each file of `src/` and of `plugin/hooks/` to its tests |
| `npm run t -- --started <file or test id>` | the same tests, each of them on the built program ([The tool inside a test](#the-tool-inside-a-test)); `npm test`, `npm run nightly` and `node tests/sabotage/run.ts` take `--started` too |
| `npm run nightly` | builds, then runs the nightly set |
| `npm run build && node tests/coverage/run.ts` | builds, then runs the commit set once and writes `coverage-list.md`: the lines of `src/` that ran in no process of the run; after `--out <file>` it takes the arguments of `tests/run.ts`, such as `loop src/core/law/glob.ts` |
| `npm run gate -- --base origin/main` | `npm test`, then the suite guard of the base, and the reviewer's pack: test ids added, changed and removed, and which of them fail on the base |
| `npm run real` | builds, then checks two real repositories, hono and gson, against their expected results; needs the network |
| `npm run build && node tests/real/speed.ts` | builds, then checks one changed file in guava and in Newtonsoft.Json with the reader cache and without it: the outputs must be the same, and the median of five checks with the cache must stay under `ONE_FILE_CHECK_MS`; needs the network |
| `node tests/real/beside/run.ts --candidate <package file>` | installs the released version and a candidate, runs both in turn on t3code, guava and Newtonsoft.Json, and prints one table that ends with PASS or FAIL ([The released version beside a candidate](#the-released-version-beside-a-candidate)); needs Linux and the network |
| `node tests/release/points.ts` | says which of the four points before a release have to be repeated; `run` does the two that a machine does ([CONTRIBUTING.md](../CONTRIBUTING.md#before-a-release)) |
| `npm run stability` | builds, then asks a real reviewer the same questions ten times and writes `tests/stability/result.json`; needs `LAWCHECK_STABILITY_MODEL` and a reviewer that answers |
| `node tests/live/run.ts` | the attack files through the real reviewer, `claude-code` on the host; writes `tests/live/result.json` |

CI runs the commit set on Linux alone. Windows and macOS run it whole in [the release gate](#the-release-gate) ([decision 244](../design/decisions.md#244-one-gate-on-the-exact-commit-before-its-tag)).

CI runs `npm run real` in its job `real` ([decision 58](../design/decisions.md#58-acceptance-tests-that-run-outside-npm-test)). `node tests/live/run.ts` runs when the text of the question or the arguments of the reviewers' programs change, and no release runs `npm run stability` ([decision 75](../design/decisions.md#75-when-the-tests-with-a-live-model-run)).

Two checks meet the releases on npm ([design/decisions.md](../design/decisions.md), "The release gate moves from the release before, and each publish is followed by an install from npm"). The test `environments/upgrade.nightly.test.ts` installs the release before from npm, lets it work in a repository, and runs the build of the checkout on what it left: the law, the settings of one machine, the passes, signed ones too, the kept failure and the reader cache. It does the same the other way round, because CI can run an older Lawcheck than a laptop. It also holds that both versions judge the same script rules and waivers the same way, and that the plugin of each gives each agent the law at the start of a session with the program of the other. It takes the schemas of the release before from the tag of that release, so each version is held to its own JSON. It needs the network. After a publish, the release workflow installs the new version from npm on Linux, macOS and Windows and runs `node tests/environments/published.ts <version>`, the first steps of the quick start with the `lawcheck` on `PATH`. For a version already on npm, `gh workflow run published.yml -f version=<version>` runs the same.

The Weekly workflow installs two plugins in the newest Claude Code, Codex CLI and Copilot CLI with `harness/agent-install.ts`: the one of `main`, from a marketplace that the program makes, and with `--released` the one of the last release, from the marketplace on GitHub. It compares what each agent holds with `main` and with the tag of that release. It then starts one session of the agent against a stand-in model on the same machine, `harness/agent-session.ts`, and reads the first request for the text of `lawcheck prime`. The `lawcheck` of that session is the latest on npm; the release gate gives its own package with `--program`. It needs the network, those programs on `PATH`, and no sign-in ([design/decisions.md](../design/decisions.md), "The weekly run installs the plugin in the newest agents").

## The release gate

`.github/workflows/release-gate.yml` starts only by hand, on the commit that goes out ([CONTRIBUTING.md](../CONTRIBUTING.md#before-a-release)). It builds the package once, gives it to every part, and ends with the job `release gate`, whose table names each part, its result and its time. `release/parts.ts` lists the parts, one machine each:

| Job | Its parts | What they run |
|---|---|---|
| `papers` | 1 | the version in every manifest, the section of the CHANGELOG, and the results of the four points that `release/results.json` holds, each with a hash of what it checked ([decision 257](../design/decisions.md#257-the-four-points-are-written-by-one-command-with-a-hash-of-what-each-checked)) |
| `commit` | 5 on Windows, 4 on macOS | the whole commit set, in the shards of `harness/shards.json` |
| `beside` | 3 | [the released version beside a candidate](#the-released-version-beside-a-candidate), one part each |
| `seeds` | 2 | the properties, each for 2 minutes with a new seed |
| `sabotage` | 7 | the sabotage list, each entry on one of them, the parts even by the measured times of their tests |
| `environments` | 4 | one git each, and beside them the package managers, the recipes of `docs/ci.md`, another owner of the files, and the upgrade from the last release |
| `limits` | 3 | the large limits, in containers of 1 GB and 2 GB |
| `deadlines` | 3 | the shipped deadlines, on each system |
| `install` | 3 | the first steps of the quick start with the package, alone and over the last release, on each system |
| `plugin` | 3 | the plugin in the newest Claude Code, Codex CLI and Copilot CLI |

Linux is not run again. The job `release gate` reads the newest run of CI on the same commit that a push or a person started, and is red when that run is red or missing. A run of a pull request does not count, because it has one Node and runs some tests inside their own process.

The gate is green only when every part is. A part that is red, cancelled, skipped or missing turns it red. Only the last attempt of a run counts, so a part that this attempt never made is missing, whatever an earlier one said. A part longer than 12 minutes is a note in the table: it is due to be split.

A red part of `seeds` shows its seed in its command. Run that command again on your machine to meet the same cases.

To prove one fix, choose what runs:

    gh workflow run release-gate.yml --ref <branch> -f jobs=limits -f tests="test 251"
    gh workflow run release-gate.yml --ref <branch> -f jobs=commit -f os=windows-latest

| Input | What it chooses |
|---|---|
| `jobs` | the jobs to run, comma separated with no spaces; empty runs every job |
| `tests` | test ids, comma separated, such as `test 251` or `R-73`; each chosen job then runs only these, and `jobs` must name the jobs that hold them |
| `os` | the one system to run: `ubuntu-latest`, `windows-latest` or `macos-latest`; `all` runs each |

The first job turns the run red for a job or a test that does not exist, for a chosen job that holds none of the tests, and for a test that no chosen job holds. The tests reach `tests/run.ts` in `LAWCHECK_ONLY`, which narrows a step to those of them it runs, so you can set it on your machine too. A step that runs none of them says so and runs nothing. A step in which one of its chosen tests does not run is red and names that test.

For a branch in work the planted faults can run by themselves:

    gh workflow run release-gate.yml --ref <branch> -f jobs=sabotage
    gh workflow run release-gate.yml --ref <branch> -f jobs=sabotage -f changed=<commit>
    gh workflow run release-gate.yml --ref <branch> -f jobs=sabotage -f faults=<entry id>,<entry id>

`changed` takes the hash of the commit the change started from and runs the entries that `run.ts --changed` chooses; `faults` takes entry ids. Both want `jobs=sabotage` and no `tests`.

A newer run of chosen parts on a branch stops the older one, whatever either chose. A whole run stops no run and is stopped by none.

A run with any input is named `Chosen parts of the release gate`, its last job is named `chosen parts`, and it counts for no release.

After a green gate on `main`, the artifact `profiles` holds what each test file took on Windows and macOS. `node tests/harness/shards.ts plan --measured win32=<file>=<run>` spreads the shards by it, and `darwin` takes the same option. The lead plans both systems after each gate. Between gates nothing on a branch can measure them, so `test 1710` holds the share of files with no measured time for Linux alone.

A new part enters when all of this holds: it names a risk for the user that the daily Linux run cannot show; someone saw it red on a real or a planted fault; it takes at most 12 minutes; it asks no model; and it is clear what to do when it is red.

## The layers

| Folder | What its tests hold |
|---|---|
| `unit/` | one file per source file |
| `acceptance/` | the tool from the outside: one command in a repository built in a temporary folder, with its exact output |
| `contract/` | the suite's own rules: every test leads with a source, the docs name only allowed tools, every code has a case, the CI groups match the sets |
| `doors/` | the contract of a door that has a simulated side in `simulator/`: the same cases on the real side and on the simulated one |
| `guard/` | the suite guard and its cases in `guard/cases/` |
| `gate/` | the code of `npm run gate`; its group of the commit set holds no tests yet |
| `properties/` | generated inputs for the promises of [design/promises.md](../design/promises.md); the nightly files run more of them |
| `security/` | the security promises: output, keys, the runner, git programs, the reviewer's frame |
| `limits/` | every limit, at its edge and past it |
| `environments/` | Node and git versions, package managers, repository shapes, CI shapes, operating systems |
| `deadlines/` | the shipped deadlines of rules and of the hook, run at their real length in the release gate |
| `docs/` | one file per page of `docs/`, named as the page, and `README.ts` for `README.md`: each fenced block of the page claimed by the file's scenario or by an existing test that checks it; `contract/docs-examples.test.ts` runs them and fails on a block no one claims |
| `sabotage/` | breaks the code on purpose, one entry of `sabotage/list.json` at a time, and expects the test the entry names to fail |
| `coverage/` | the code of the coverage list; it holds no tests, and `contract/coverage-list.test.ts` tests it |
| `harness/` | the code that runs the tool in tests, as a program or inside, and checks every run |
| `real/`, `stability/`, `live/` | the runs outside `npm test`, and their committed results: `real/` runs in its own CI job, the others by hand |
| `agent/samples/` | what Codex and Copilot CLI gave the hook at the start of a real session |

The folders `sample/`, `reviewer-sample/`, `uses-sample/` and `languages-sample/` hold repositories that tests copy. They hold no tests of their own.

Every run of the tool in a test passes the checks of `harness/invariants.ts`: `harness-1` to `harness-8` and `harness-count`. Among them, the exit code is 0, 1 or 2, standard error is empty unless the test expects text there, no process outlives the run, and git is unchanged.

## The tool inside a test

A test asks for a run of the tool with `lawcheck()` of `acceptance/helpers.ts`. In the files that `INSIDE_FILES` of `harness/inside.ts` lists, that run stays in the process of the test: it calls `run()` of `src/app/run.ts` and hands it the real disk, git, readers and providers, and in place of the runner of script rules `simulator/rules.ts`, which loads a rule file in the test's process and reads its answer with the runner's and the tool's own code. That side holds nothing of a rule's isolation, so `doors/rules.test.ts` runs the same cases on it and on the runner, and `REAL_RULES_FILES` of `harness/inside.ts`, with every file of `security/`, keeps the runner. In every other file it starts the built program. The two ways take the same tests and the same checks of `harness/invariants.ts`.

With `--started` every run is the built program again. CI gives `--started` to each run but that of a pull request, and every part of the release gate has it. The weekly coverage list, which judges nothing, follows the list of files, as `npm test` on a computer does.

- A call that gives Node arguments, another copy of the tool, limits of its own, standard input or a variable of Node's own starts the program in a listed file too.
- Runs inside take turns, because the process has one temporary folder. A test that holds one run open while it waits for another needs the program.
- A run inside does not pass the threads and the exit of `src/cli.ts` and `src/work.ts`. The tests of signals, limits, output, installation and the rule runner stay off the list for that reason, and so does `acceptance/cli.test.ts`, where test 1606 compares both ways command by command.
- An error that nothing catches, thrown in a callback or by a promise nobody waits for, ends a run inside with `internal`, as it ends the program. The test's own does so too, such as one its fake reviewer throws: the failure then shows the stack of the error, which says whose it is.
- What the code writes to standard error or standard output past the result reaches no check of a run inside. The rule `programs-own-the-process` refuses such a line in `src/`, and `--started` shows it.
- What a rule prints is masked and escaped by `src/thread.ts`, for which the harness stands in inside. A test of that starts the program with `lawcheckAt(CLI, …)`. On the simulated side a rule prints to the output of the test file, and the run shows none of it.
- The simulated side lets a rule do what the runner refuses: read outside the root, write, start a program, use the network, read the variables of the process, pass its time limit. A test whose rule does one of these keeps the runner.
- On the simulated side a rule starts anew for each portion of a run, where a runner may keep its variables, and what it leaves in a global object or a CommonJS module reaches the rules after it, where a runner is not used again. A rule that fails in the background ends the run inside with `internal`.
- A request of a run inside reaches a server the test itself runs. A port of the computer that is not one answers as a closed port, and any other address fails the run.
- A rule that ends its process, or a fault that does, ends the test file with it inside.
- The list may only grow.

The process of a test file that stays after its last test, held by a server, a timer or a child nobody ended, is ended after `FILE_STAYS_MS` of `numbers.ts`, and the file is red: the report names it and what held it. A file that hangs inside a test or before its first one is not ended this way. A test is cut by the runner's own timeout, and the jobs of CI that run tests have a time limit.

After a run, the reporter prints how many programs the test files started, and how many of them were the tool and git. What a started program starts itself is not in that number.

## The released version beside a candidate

`node tests/real/beside/run.ts --candidate <package file>` stands a candidate beside the latest version on npm, on one machine, over public repositories pinned at a commit. `--old` names another version or package file. `--cache <folder>` keeps the fetched repositories for the next run. Exit 0 is PASS, 1 is FAIL, and 2 means the check could not run, for example without the network.

`tests/real/beside/container.sh` runs the same in a throwaway container, with the package of this checkout as the candidate.

| `--part` | What it runs | Red when |
|---|---|---|
| `light` | every file of t3code, both versions in turn, twice each | see below |
| `heavy` | the candidate alone on t3code under a law of 139 types and 18 rules, twice: one changed file over 512 KiB, then every file | a run ends without an answer, the two answers differ, the break planted in the changed file is not found, or the output of every file is 8 MiB or less |
| `pair` | guava and Newtonsoft.Json: every file twice, then one changed file five times | see below |

In `light` and `pair` a candidate is red in these cases:

- it takes twice the time, the memory or the number of programs of the released version, by `BESIDE_RED_RATIO` of `numbers.ts`;
- it loses or adds a finding that `real/beside/allowed-differences.json` does not name;
- a run of either version ends without an answer, or a version answers differently the second time;
- the released version finds nothing, because a law that reaches no file makes any two builds agree.

In every part a run is red when its exit code is not the one its findings call for: 1 when one of them has `blocking: true`, else 0.

A smaller difference is a note: a quarter more time or memory, or one program more. A time under 100 ms and a memory under 128 MB in the candidate are never red and never a note, however many times more they are, because a person does not feel them. Of the runs of one version the shortest time counts and the highest memory.

An entry of `allowed-differences.json` has four keys: `repository`, `change` (`new`, `gone`, or `debt` for an error that the candidate gives as debt in the same words at the same line), `finding` (a regular expression over the line of the finding) and `changelog` (the line of `CHANGELOG.md` that tells the user, word for word). The line must stand above the heading of the released version that the check installed: an entry ends with the release that brings its difference, and the check then stops until the entry is taken out.

The first line of the output names the two versions that were installed, each with a short hash of its files, because a candidate can carry the number of the released version. When both packages hold the same files, a note says so, and the run stays green.

The laws in `real/beside/laws/` are artificial.

## Whether the tests hold the code

Two things show a place where a fault would turn no test red, and neither is a threshold.

- The coverage list names the lines of `src/` that ran in no process of the commit set. The Weekly workflow writes it once a week, on the page of its run and as the artifact `coverage-list`. A line on it is either dead or untested, and a person reads it to tell which. A line counts as reached when any part of it ran. The rule runner starts with an empty environment and no right to write, so the list says of each file of `src/runner/` that it is counted only in part. A process that a test kills writes nothing.
- The sabotage list, `sabotage/list.json`, plants one fault at a time and expects the test its entry names to turn red. A reached line can still be unheld: a test may run it and assert nothing about it. A new entry is shown with `node tests/sabotage/run.ts <entry id>`, and once more with `--started` when its test runs the tool inside. It first runs the test on the unbroken code and takes only a green there.
- `node tests/sabotage/run.ts --part <n>/<of>` runs one of `<of>` shares of the entries, after `--changed` or the ids have chosen them. Every entry is in exactly one share. The first machine of a whole run of the release gate takes its share through `sabotage/sabotage.nightly.test.ts`, told by `LAWCHECK_FAULT_PART`, so the tests of the runner in that file run once. The other machines start the runner themselves, at the speed and seed of a nightly run, as that file's tests run.
- `node tests/sabotage/run.ts --changed <base>` runs only the entries that the change since `<base>` can touch, and says how many it left out. An entry runs when one of these differs from the base: its `file`, the entry itself, the test file that kills it, or a file that test imports from `tests/`. A change of `tests/harness/` (its shard plan apart), of `package-lock.json` or of a `tsconfig` file runs every entry. What the test reaches beyond the entry's `file` does not count: a change of another source can leave a test green with its fault planted, and a data file a test reads by its path, a sample repository among them, is not followed either. The whole list runs once for a batch on `main` and in the gate before a release, so such a fault is found there and not on the branch.

## The labels in test names

Every test name starts with its source and a colon ([decision 79](../design/decisions.md#79-every-test-leads-its-name-with-its-source)). The rail `contract/spec-map.test.ts` fails on a name with no source, or with a promise, harness check, section label or decision that does not exist; it checks test numbers and finding ids only for their form.

| Label | What it is |
|---|---|
| `test N:` or `tests N and M:` | the number of an acceptance test; a new acceptance test takes a number above the highest in use, never one that `design/decisions.md` or `tests/weakenings.md` names, and the unit tests of its parts may carry it too; outside `unit/`, a number leads names in one file, except the pairs of `contract/shared-numbers.json`, a list that may only shrink, and `contract/spec-map.test.ts` fails on any other pair |
| `I-<name>-<n>:` | a promise of [design/promises.md](../design/promises.md) |
| `harness-<n>:` | a check of `harness/invariants.ts` |
| `S<report>-<n>:`, `R-<n>:`, `U-<n>:`, `T1:` to `T8:` | the number of a bug found in a stress test (`S`), a review (`R`), a user's report (`U`) or Lawcheck's own law (`T`); the test is its regression test |
| `question N:` | a decision of [design/decisions.md](../design/decisions.md), by the same number |
| `<slice> §<n>:` | a topic of the first design, written as one spec per slice before the build; the table below says what each covers and where it is described |

A finding id may also follow an acceptance test number: `test 240: S8-8, R-82, a write that fails` ([decision 96](../design/decisions.md#96-the-rail-over-the-whole-suite)).

| Section label | What it covers | Described in |
|---|---|---|
| `check-slice §2` | the law file, types and patterns | [docs/law.md](../docs/law.md) |
| `check-slice §3` | the script rule contract and the runner | [docs/script-rules.md](../docs/script-rules.md) |
| `check-slice §4` | the command `check`, the base and the change | [docs/change.md](../docs/change.md) |
| `check-slice §5` | waivers | [docs/waivers.md](../docs/waivers.md) |
| `check-slice §6` | output and exit codes | [docs/codes.md](../docs/codes.md), [docs/json.md](../docs/json.md) |
| `commands-slice §2` | what every command shares: usage, errors, the `next:` line | [docs/commands.md](../docs/commands.md#every-command), [docs/codes.md](../docs/codes.md) |
| `commands-slice §3` | `init` | [docs/commands.md](../docs/commands.md#init), [docs/files.md](../docs/files.md), [docs/first-law.md](../docs/first-law.md) |
| `commands-slice §4` | `prime` | [docs/commands.md](../docs/commands.md#prime), [docs/other-agents.md](../docs/other-agents.md), [docs/json.md](../docs/json.md) |
| `commands-slice §5` | `try` | [docs/script-rules.md](../docs/script-rules.md), [docs/reviewer-rules.md](../docs/reviewer-rules.md) |
| `commands-slice §6` | `explain` | [docs/commands.md](../docs/commands.md#explain), [docs/json.md](../docs/json.md) |
| `commands-slice §7` | `docs` | [docs/commands.md](../docs/commands.md#docs), [docs/json.md](../docs/json.md) |
| `commands-slice §8` | `doctor`, and a change of the law | [docs/commands.md](../docs/commands.md#doctor), [docs/ci.md](../docs/ci.md#a-change-to-the-law), [docs/json.md](../docs/json.md) |
| `dependency-slice §2` | `may_use` in the law | [docs/law.md](../docs/law.md) |
| `dependency-slice §3.1` | what counts as a use | [docs/languages.md](../docs/languages.md) |
| `dependency-slice §3.2` | which files are read for uses | [docs/languages.md](../docs/languages.md) |
| `dependency-slice §3.3` | the readers | [docs/languages.md](../docs/languages.md) |
| `dependency-slice §3.5` | from a use to a type | [docs/languages.md](../docs/languages.md) |
| `dependency-slice §5` | the findings and output of uses | [docs/languages.md](../docs/languages.md), [docs/codes.md](../docs/codes.md) |
| `dependency-slice §6` | the readers and their grammars | [docs/languages.md](../docs/languages.md) |
| `plugin-slice §5` | the hook: its deadline, its root and its runner | [docs/plugin.md](../docs/plugin.md), [docs/config.md](../docs/config.md) |
| `release-readiness §Package` | what the npm package holds | `package.json` |
| `reviewer-slice §2` | reviewer rules in the law | [docs/reviewer-rules.md](../docs/reviewer-rules.md) |
| `reviewer-slice §4` | the review: what the reviewer receives and must answer | [docs/reviewer-rules.md](../docs/reviewer-rules.md) |
| `reviewer-slice §5` | verdicts | [docs/reviewer-rules.md](../docs/reviewer-rules.md) |
| `reviewer-slice §6` | providers, keys and config | [docs/providers.md](../docs/providers.md), [docs/config.md](../docs/config.md) |
| `reviewer-slice §7` | the cap on reviewer calls | [docs/config.md](../docs/config.md) |
| `reviewer-slice §8` | `check --review` | [docs/reviewer-rules.md](../docs/reviewer-rules.md) |

## The suite guard

Agents write most of this code, and an agent under pressure makes a red test green by weakening it. The suite guard, in `guard/`, compares a change with its base and finds what makes the suite weaker: a removed or renamed test, a changed expected output, a changed or removed sabotage entry, a changed harness, a raised time budget, a changed guard or CI file, a changed law of the repository. Each such weakening passes only with a row in `weakenings.md` that gives its reason, an anchor and an approver. The change adds that row itself, except for the four kinds the owner approves: their row lands on `main` first, in a change of its own, and names the change it approves with `approves <hash>`.

- The rows of `weakenings.md` are only ever added. The guard refuses a change that edits or removes one.
- A changed or removed row of [design/promises.md](../design/promises.md), a changed example block of `docs/codes.md` or `docs/json.md`, and a changed or removed row of the code table of `docs/codes.md` or of a field table of `docs/json.md` (read by its first cell, under its heading), is `promise-changed`; an added row is no weakening. A removed or renamed test needs an anchor: the test number (`test <n>`; an older row writes `row <n>` for the same number) or the `S<r>-<n>` finding its name leads with, a promise it names whose row the same change changes, `ruling <n>` of design/decisions.md, or `Runes <version>`.
- A sabotage entry that only follows its code to another file is no weakening and needs no row: nothing but its `file` changed, the old file no longer holds its `find` text, and the new file holds it once. Any other change of an entry is `sabotage-changed`.
- `guard/config.json` says who approves each kind. A fresh reviewer agent approves most kinds. The owner approves `promise-changed`, `guard-changed`, `ci-changed` and `threshold-lowered` ([decision 76](../design/decisions.md#76-who-may-weaken-the-suite)).
- The guard that judges a change is always the one on the base, never the one on the branch. CI runs it from `.github/workflows/guard.yml`, and `npm run gate` runs it locally.
- When the guard refuses, it prints the row it needs. Run the guard of the base alone with `node tests/guard/from-base.ts --base origin/main`.

The opening paragraph of `weakenings.md` and its older rows name `spec/questions.md` and the rows of the specs, the anchors of the first design. They stay as they were written. [design/decisions.md](../design/decisions.md) keeps the decisions it took over under the same numbers. The kind `finding-weakened` that the opening paragraph lists is gone with the findings ledger.

`numbers.ts` holds the budgets, the seed and the counts that may only move one way. A test that takes more time than its budget fails, and a budget raised in `numbers.ts` is a weakening. So is any change of its code, the part that is not one of the numbers the guard reads, such as `testBudget`: code can raise a budget that no number shows, so the guard reports it as `threshold-lowered` of `tests/numbers.ts`. When the budget is a test's only failure, `run.ts` runs it once more alone after the run, but only when nothing else of the run failed: no other test, no describe and no process of a test file. Green there, the test counts once, as passed, the run lists it as slow under load, and the run stays green; red there, or not run alone because something else failed, the run is red. A test red on an assertion never runs again ([design/decisions.md](../design/decisions.md), "A test that fails only its time budget runs once more alone"). Neither does a test with a run that the harness had to end: a run that hangs is red at once, and never counts as slow. Its message says when the run last printed and whether it had given a whole JSON answer, and on Linux what its threads waited for. A new number alone, with its direction in `stronger`, is no weakening. A value is read as written up to the type after `as` or `satisfies`: anything else after it, such as `0 as number || 90_000`, leaves the value unreadable and is refused. A test or a helper that names a larger time of `numbers.ts` than it named before, a different `*_MS` or a new one, is `threshold-lowered` of that file, and so is a test that named none and now names a time past `RUN_BUDGET_MS`; a new test is no weakening. The guard compares the times each test names one by one, from the largest down, and pads the shorter list with `RUN_BUDGET_MS`, so a call whose time rises, a call that drops its time and falls to the default, and a time named by two strings joined with `+` are all read. A new test is no weakening, except in a file that loses a test in the same change: a new test whose times are larger than those of each removed test is a rise, which is how a rename with a larger time shows. A time written as a bare name, such as `KILLED_GRACE_MS` in a call or in a choice between two numbers, is read too, outside `import` lines, by the name and the count of its uses in a test or in the part of a file outside its tests: a name that is new there and holds more than the longest time whose uses fell, or, when no use fell, more than everything the test named and `RUN_BUDGET_MS`, is `threshold-lowered` of that file. That is how a switch to a new, larger number shows even when no string names it. A name the code builds in any other way, from a variable or a call, is not read, and a reviewer reads every change to the times a test names. The guard compares numbers only: an exported text or list of `numbers.ts` is no value it compares, so once code reads one, a later change of it can raise a budget that no check sees, and a reviewer reads every change to such a constant. A test's budget is `TEST_BUDGET_MS`, 20 seconds, and on Windows `WINDOWS_TEST_BUDGET_MS`, 90 seconds, because a fresh Windows runner can stall for up to a minute. When `SLOW_TESTS` lists the test for the system it runs on, the budget is the test's fixed waits plus `SLOW_MARGIN`, 20, times the rest of its longest measured time there, rounded up to 5 seconds, and never less than that system's default. The entries of `SLOW_TESTS` live in two files, `harness/slow-acceptance.ts` for the tests of `acceptance/` and `harness/slow-other.ts` for the rest. `numbers.ts` exports them as one list, and the guard reads the three files as one table of numbers.
