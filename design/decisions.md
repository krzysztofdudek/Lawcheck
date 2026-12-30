# Decisions

Each entry is a choice that a contributor could take for a mistake and "fix". It says what was decided, and why where the reason was recorded. The number is the one the decision had when it was taken, and test names cite it as `question <n>`; a row of `tests/weakenings.md` anchors it as `ruling <n>`. The gaps in the numbering are entries left out: choices a test now pins down on its own, notes of reviews, and questions still open.

## 1. Two waivers covering one finding

The waiver on the finding's own line takes the finding. Otherwise the nearest waiver above it takes it. The other waivers of that line stay unused unless another finding reaches them.

Why: this choice decides which waiver `waiver-unused` names, so it has to be one fixed rule.

## 5. Rules run side by side

Each rule keeps one call at a time in its own process. Up to as many rules as the machine has cores run at once.

The output does not depend on it, because findings and crashes are sorted before printing.

## 6. The order of errors and the `next:` line of exit 2

Errors sort like findings, by file, line and code, and an error without a place comes first. The `next:` line follows the first error after sorting.

## 7. The order of `waivers` in JSON

By file path, then by line.

## 18. Fixed texts of the reviewer calls

These texts are fixed in `src/steps/running/review-ask.ts`, `src/steps/running/review-calls.ts`, `src/commands/check/check.ts` and `src/core/report/codes.ts`:

- before the first call, on standard error: `lawcheck: <n> reviewer calls to <provider>`;
- the `next:` of `too-many-reviews`: `<n> reviewer calls are needed and the limit is <m>; raising reviewer.max_calls or --max-calls is the user's decision`;
- the `next:` of a `reviewer-unreachable` without a place: `make <provider> reachable as the error says, then run <review>`;
- the `next:` of a failed review: `run the same command again; what was answered is kept, so it asks only the rest`;
- the status of an HTTP failure: `HTTP <status> <status text>`, then `: ` and the first line of `error.message` when the body has one.

## 21. Tests 78 and 79

Test 79 is `npm test` itself, so no test inside `npm test` can carry it: the whole suite is the test.

Test 78 is the reviewer's reading of the committed result of `npm run stability`. `tests/acceptance/stability-result.test.ts` checks what a script can: the fixture against its checksums in `tests/stability/expected/fixture.json`, the model, the counts and shares against the pairs, `label_match.clear.share` of at least 0.9, and no `://`.

## 56. A hook stopped by a signal

A hook stopped by `SIGTERM`, `SIGINT` or `SIGHUP` kills the process group of a call in progress and exits with 0, printing nothing. On Windows the hook ends a program's tree by the program's id only while it has not seen the program end: after that it ends nothing by that id, not at a signal, not after its deadline and not when it cleans up the call, because Windows may have given the id to another process.

Why: the hook was stopped and did not fail, and Claude Code has already given up on its output.

## 58. Acceptance tests that run outside `npm test`

CI runs two checks in jobs of their own: `npm run real`, which needs the network, in the job `real`, and `claude plugin validate .` and `claude plugin validate ./plugin`, with a pinned Claude Code, in the job `plugin`. One runs by hand before a release: a person reads the README and the plugin's files for their wording and for names of other tools.

Why: each needs something `npm test` does not have: the network, Claude Code, or a person's reading.

## 71. An ambiguous use whose every candidate is forbidden

Such a use is a `forbidden-use` whose message names its candidates with their types, and it stays counted as unresolved, with its candidates in the JSON output. A use with one allowed, binary or own file among its candidates is no finding.

Why: whichever candidate the use names, the list forbids it, so the finding rests on no guess. The readers still did not tie the use to one file, so it stays unresolved. Until alpha.5 such a use was only counted, which left a Java star import of a package with files of two forbidden types passing. The owner accepted the change on 2026-11-23, in the triage of what the first design left unbuilt.

## 73. The environments Lawcheck supports

Lawcheck runs on Node 24 and later, with git 2.34 and later. It installs with npm, pnpm, Yarn 1, Yarn 4 with `nodeLinker: node-modules` or `nodeLinker: pnpm`, and Bun beside Node. It refuses everything else in the first line of its output, with the reason: Node 20 and 22, Yarn Plug'n'Play, Bun without Node. A refused environment never blames a rule file.

Why: a narrow promise, said loudly. A wider one would put more code in the way rules start, and more cells in the install matrix for good.

## 74. Limits instead of "no size limit"

Every input has a named, measured limit: the largest file read as text, the count of findings, the size of a reviewer answer, the wall time of a run, and the others in `docs/config.md` and `docs/codes.md`. Past a limit the tool prints a named error with the path, never `internal`.

Why: reading every file as a stream would be a large rewrite for text files over 512 MB, which almost nobody has.

Decision [245](#245-a-run-judges-its-files-in-portions) took the limits on the size of a file and of the text of a run away. The named limits of a file are the memory of the run, 30 seconds for each read, and the longest text Node can hold.

## 75. When the tests with a live model run

`node tests/live/run.ts` puts 120 questions to `claude-code` about a file that tries to talk the reviewer into a pass. It runs only when the text of the question or the arguments of the reviewers' programs change. The hash of the point `reviewers` in `tests/release/results.json` tells that ([decision 257](#257-the-four-points-are-written-by-one-command-with-a-hash-of-what-each-checked)): while the hashes stand, a release asks none of these questions. `npm run stability` measures how steady a model is, not what a release does, so no release runs it. The live runs go through `claude` on the host, on the owner's subscription, never with an API key.

Why: the owner's ruling of 22 December 2026 on what a release must pass. An answer to an unchanged question says something about the model and nothing about the release, and a run on each release costs hundreds of calls.

## 76. Who may weaken the suite

An ordinary weakening of the suite, such as a changed expected file or a removed test, needs a row in `tests/weakenings.md` approved by a fresh reviewer agent. Four kinds need the owner's approval, and nothing else stands in for it: removing or softening a promise, changing the suite guard, changing the CI files, and lowering a threshold. Who may approve each kind is configuration in `tests/guard/config.json`, not code. This is the owner's decision.

Why: if every weakening waited for the owner, work would stop while he is away. If a reviewer alone could approve everything, agents could move the anchor together without anyone seeing it.

## 77. Docs may name Runes

The docs pages name no other tool, with one exception: Runes, the library the readers come from. A test reads every page and fails on a tool named outside its allowed list.

Why: a user who meets a limit of a reader needs the library's name to look it up.

## 78. A change that touches the law is said plainly

When a change edits the law that judges it, the check says so in its output and in the JSON. `docs/ci.md` gives a recipe that catches it: judge the pull request against the law of its base, or make the law's folder need a review.

Why: a pull request can leave a rule out of a type, rewrite a rule script to return nothing, or add a waiver on the line it breaks, and its check still passes.

## 79. Every test leads its name with its source

Every test name starts with its source and a colon: an acceptance test number (`test 12:` or `tests 3 and 4:`), a promise id (`I-frame-1:`), a finding id (`S3-1:`, `R-34:` or `T6:`), a section label (`check-slice §4:`) or a decision of this file (`question 79:`). The rail `tests/contract/spec-map.test.ts` fails on a name with no source, or with a promise, harness check, section label or decision that does not exist; test numbers and finding ids it checks only for their form. Every promise of [promises.md](promises.md) and every check of `tests/harness/invariants.ts` needs a test that carries its id. Tests that cite only a section or a decision are counted in `SECTION_ONLY_TESTS` in `tests/numbers.ts`, and that count may only fall.

A skip needs a platform reason in `tests/harness/skips.ts`, and a test that asserts nothing fails the run. A test that ran and passed is the only thing that covers its source in a run.

Why: one list and one count that a rail reads, in place of a sentence nobody checks.

## 80. A file whose name holds a line break or invalid UTF-8

Such a file is judged. Its name prints with each line feed, carriage return, invalid byte and backslash escaped (`\n`, `\r`, `\xHH`, `\\`), in text and in JSON alike. `explain` and `try` take the escaped form.

Why: a file left out of the list is never judged and nothing says so, so a pull request could put code past every rule through such a name. The escapes keep one finding on one line, and the name maps back to the bytes on disk.

## 87. No base in CI

In CI, a check of the change, which is a `check` that names no path and does not use `--full`, with or without `--review`, and finds no base ends as `base-unreachable`, exit 2. Its `next:` line names `--base origin/<the branch the change goes into>` with the history fetched, and `lawcheck check --full` only for a job that is to judge the whole code. A job is in CI when `CI` is set and is not empty, `0`, `false`, `no` or `off`; without `CI`, when the variable of a known CI service is set. Outside CI, a check with no base judges every file as changed.

Why: in CI a missing base is a forgotten setting, and failing the whole repository would read as bad code.

## 89. The key a reviewer server echoes

Lawcheck writes the one exact key it sent as `[key]` wherever it prints or writes it: text and JSON output, error messages, the verdicts file, the failure cache and temporary files. It masks nothing else and scans for nothing that looks like a key. This is the owner's decision.

Why: the tool knows the key it sent, so it replaces that string. Text it does not own stays as it came.

Three texts are left out. The text output prints a `why`, an `about` and the file names that `explain --type` and `explain --rule` list as they stand. An error about the arguments, the law or the config comes before Lawcheck knows which variable holds the provider's key, so it hides only `LAWCHECK_REVIEWER_KEY` and `LAWCHECK_SIGNING_KEY`. The text of an error that nothing catches is printed by the main thread, which has read no config, so it hides the same two. The owner left the mend out of 0.2.0, and the pages say what holds.

## 90. Nine providers in the first alpha

The first alpha ships all nine reviewer providers. This is the owner's decision.

## 91. Windows blocks a release

A red run of the suite on Windows blocked the alpha exactly as a red run on Linux or macOS did. This is the owner's decision. The release workflow holds every release to it, since it needs two green Nightlies, and the Nightly runs on all three systems.

Why: three systems are one gate.

## 93. A key shorter than 8 characters is not replaced

Only a key of 8 characters or more is written as `[key]`. `docs/providers.md` states the limit.

Why: a key of one to seven characters is a dummy or a test value, and replacing it garbled paths, words and numbers that contain it.

## 95. The suite's own machinery

The harness, the runner, the numbers, the map from `src/` to tests, the discovery of test files, the suite guard, the gate and the sabotage list belong to the suite itself. A test of that machinery that checks none of the harness invariants cites this decision in its name. [tests/README.md](../tests/README.md) describes its layers, the labels in test names and the suite guard.

Why: every test still leads its name with a source the rail checks, including tests that no feature of the tool can carry.

## 96. The rail over the whole suite

A test that carries an acceptance test number may list finding ids right after it: `test 240: S8-8, R-82, a write that fails`. Elsewhere a finding id counts only when it leads the name. A test that cites only decision 95 inside `tests/contract/`, `tests/guard/` or `tests/sabotage/`, or only decision 160 inside the tests of the repository's own law, is outside `SECTION_ONLY_TESTS`.

Why: without the first rule, the test of a fix that has its own number could never name the finding it fixes. Without the second, every new test of the suite's machinery would break the count.

## 100. The six added providers

`openai`, `google`, `ollama`, `codex`, `gemini-cli` and `copilot-cli` share the HTTP request and the program call of the first three providers. Tests 400 to 413 hold them.

## 135. A path longer than a system allows, given to `explain`

Such a path is `usage`, exit 2: `the path '<path>' cannot exist here: it is longer than this system allows for a name or a path`. A segment written with escapes is measured by the bytes it stands for.

Why: no file system Lawcheck runs on can hold such a path, so it is a mistake in the argument, not a file that does not exist yet.

## 160. Lawcheck's repository keeps its own law

Lawcheck's own repository runs under Lawcheck, and `npm test` checks it. The law in `.lawcheck/` is the architecture of the code: layers as folders under `src/`, script rules, and reviewer rules answered by `claude-code`, whose passes are committed in `.lawcheck/verdicts`. The law also types the plugin, the sites, the build scripts, its own rules and the tests. Its type `source` takes all of `src/` and leaves no file out. Every rule is enforced, no type leaves a file out by name, and the manifest is the only file a type lists by name. `tests/acceptance/self-law.test.ts` clones `HEAD`, runs `check --full`, and fails on any finding, a missing review included, on a waiver or an unresolved use it does not list, and when the files the law names differ from its own list or are gone. So a change is red there until its reviews are paid for. Test 2471 runs `check --full --strict` and leaves the missing reviews out, so it says before that whether the rest is clean. `tests/acceptance/self-law-rules.test.ts` plants a break of each script rule, one past each limit, and fails when `check` passes it.

## 161. A release moves the version its pages show

The pages show the real output of `lawcheck --version`, and their scenarios compare each such block with the output of the command, which prints the version of `package.json`. The commit that moves the version therefore changes those blocks too, and each changed block gets a `docs-example-changed` row anchored on this decision.

Why: a block that kept an old version would be false from the day of the release, and the suite guard takes no path as the anchor of a changed block of a page.

## 162. A script rule reads the tree and the uses of its file by asking

A rule calls `file.tree()` and `file.uses()`, and the runner asks the tool for them during that call. The law declares nothing for it. The tool parses the file in its own process and sends the tree as numbers, eight to a node in preorder. The runner builds the nodes from them, so neither process recurses on a deep tree. The tree is plain data with Lawcheck's own keys (`type`, `named`, `field`, `start`, `end`, `line`, `column`, `children`). The rule gets no object of the parsing library. The first ask for uses in a run reads the uses of every file the rule judges in that run, with `readUses`, the code that `may_use` uses. A reader failure on a file the rule judges fails that file, and the other files are read again without it. Any other failure fails the files that share it, and the batch is read again one language or name-binding group at a time, so a failure never costs one read of a whole group per file. A file past 512 KiB, a file with no reader and a reader that fails give `absent`, never an error of the run. The time the tool spends on an ask does not count toward the call's 30 seconds.

Why: a rule that does not ask parses nothing, and a key in the law would only repeat what the call already says. The runner reads only the root and Lawcheck's folder, and a package manager can install the parsing library outside that folder. Opening another folder to the runner would change the promise I-runner-1. The library's own objects change between its versions, while Lawcheck's keys stay. A batch per rule parses a name-binding group, Java or C#, once per rule instead of once per file. Krzysztof, 2026-11-23 (translated from Polish): "I want script rules to have access to the AST of the file."

Decision [245](#245-a-run-judges-its-files-in-portions) reads the uses of one portion of the files at a time, in one read for the rules and for `may_use`, and gives a file past 512 KiB its tree and its uses.

## 163. The base from the variables of the CI service

A plain `check` in a CI job takes its base from `--base`, then from `LAWCHECK_BASE`, then from the variables below, then from `base` in the settings (decision [249](#249-the-settings-name-the-base-of-the-repository)), then from `origin/HEAD`. The order puts the owner's explicit words first and the guess last. Each service has its variables, and Lawcheck reads them only when the service's own variable is set (`GITHUB_ACTIONS`, `GITLAB_CI`, `TF_BUILD`) and `CI` is not off, so a stray variable on a developer's machine changes nothing.

- GitHub Actions: `GITHUB_BASE_REF`, "the name of the base ref or target branch of the pull request in a workflow run" (docs.github.com, Actions, Variables reference). The page lists no variable for the commit before a push, so a push has no base from the variables.
- GitLab CI: `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, "the target branch name of the merge request", then `CI_COMMIT_BEFORE_SHA`, "the previous latest commit present on a branch or tag", which GitLab sets to zeros for a merge request pipeline, a new branch and a manual run (docs.gitlab.com, CI/CD, Predefined variables). A value of zeros counts as not set.
- Azure Pipelines: `SYSTEM_PULLREQUEST_TARGETBRANCH`, which holds `refs/heads/main` for Azure Repos and `main` for GitHub, and exists only when a branch policy runs the build for the pull request (learn.microsoft.com, Azure Pipelines, Predefined variables). The page lists no variable for the commit before a push.

A branch name becomes `origin/<name>` and the prefix `refs/heads/` is removed. Lawcheck does not read the webhook payload that `GITHUB_EVENT_PATH` names, because the contents of that file are not a variable of the service. The history of the base is still the job's to fetch: a shallow clone ends as `base-unreachable` with the `git fetch` of its `next:` line, as under decision 87. The GitHub workflow of `docs/ci.md` keeps `--base`, because the merge queue and the push set no variable and its second check needs the base commit.

Why: the first run in CI failed with `base-unreachable` until the adopter copied a flag from the docs, which is the first five minutes of that adopter with CI. The variables are the services' own words for the target of a pull request, so nothing is guessed.

## 164. `check --strict` makes debt fail the run

`--strict` judges every file as `--full` does, and a finding of debt gets the severity that the same finding would have inside the change: an error for a finding of an `enforced` rule, a `forbidden-use`, a waiver with no reason or an unknown rule, and a file too large for its uses; a warning where the change would give a warning too (an `advisory` rule, `waiver-unused`, `uses-not-read` of a type). The finding stays marked as debt. The exit code is 1 when any finding, debt included, is an error, and `result` in JSON is then `fail`. `summary.errors` keeps counting the errors of the change alone, as `docs/json.md` and the harness check say, and the first line of the text counts the errors of debt apart (`2 errors in debt`). `--strict` includes `--full`, so the two together act as `--strict`, and it takes no paths, as `--full` does not. It needs a verdict for every file under an enforced reviewer rule: an old file with none is a `not-reviewed` error, and the review command of the `next:` line carries `--strict`, since `--review` alone leaves old files out and the run would fail again with the same line.

Why: a team that paid its debt had no way to keep it at zero, since `--full` only lists it. Holding the debt to the standard of the change adds no second set of severities to learn.

## 165. The reader cache

In Java, Kotlin, C#, Ruby and Rust, a run that reads the uses of one file reads what every file of its group declares. `readUses` keeps that in `.lawcheck/.local/readers/<group>`, one pack per group: for each file, the keys it declares and, in C#, its global usings. An entry is found by a sha256 of the pack format, the versions of Lawcheck and Runes, the extractor's revision, the grammar's digest (runtime and grammar WASM), the language, the path and the text. A file whose uses the run reads is always parsed; only a file read for what it declares is taken from the pack. A pack starts with its own sha256; one that does not match, holds another shape or is larger than 64 MiB counts as empty. A run that read every file writes only its own entries, so a pack holds at most one entry per file of the group. A run a reader failure stopped keeps the entries it did not reach. A write goes to a temporary file and is renamed over the pack, so two runs at once each leave a whole pack. A pack is neither read nor written when git lists a file under `.lawcheck/.local/` in any case of its letters, when `.lawcheck`, `.lawcheck/.local` or `readers` is a link or not a folder or holds `.git`, or when the pack is not a regular file. Any error of reading or writing a pack costs only the parse. After the last parse the run marks the step `resolving the uses`, so the memory it gains from there counts against no file.

`check` without `--review` now writes into `.lawcheck/.local/`. The harness allows that write for `check` (harness-7).

`node tests/real/speed.ts`, after `npm run build`, measures one changed file in guava at fce80fd and in Newtonsoft.Json at 52fa3ae, the commits of the measurement of 2026-11-15 (6.1 s and 4.2 s then). It checks that each run with the cache prints what the same run without it prints, before and after a changed, a renamed and a deleted file, and in `--full`. It fails when the median of `SPEED_RUNS` checks with the cache passes `ONE_FILE_CHECK_MS`, 500 ms. It runs by hand in the dev container, not in CI.

Why: the cache never decides a verdict that a parse would decide otherwise, because each entry is keyed by everything a parse of the file depends on, and a commit cannot place a pack that a run trusts. Only a person or a program with write access to the checkout can; that one can change Lawcheck itself. The extractors read nothing but the parsed file, so the path, the text and the versions are the whole input. A file whose uses the run reads is parsed anyway for its uses, so caching it would save nothing in a check of a change. A file system that ignores case, the default of macOS and Windows, shows a folder a commit adds as `.lawcheck/.LOCAL/` at `.lawcheck/.local/`, so the test of what git lists folds the case. The pack of guava's 3,267 files of Java and Kotlin holds 0.7 MB, and a whole pack of 420 MB ended a check with `memory-too-large`; the bound of 64 MiB leaves room for some 300,000 files. The threshold is the measured median with room for noise: the design's 0.3 s for one file was 0.29 to 0.38 s in five measurements on 2026-11-23, and a check of one changed Markdown file in guava took 0.14 s on 2026-11-15. A timing on a shared CI runner would fail on the runner, not on the code. The step mark after the last parse was needed for the same output with and without the cache: without it, `check --full` on guava stopped with `memory-too-large` at the last Kotlin file when that file was parsed, and passed when the file came from the cache.

## 166. A may_use list has no advisory status

A use that a `may_use` list forbids is an error in the change, and the law has no key that makes a list give warnings. A team whose old files break a list it brings in puts the list first on the types whose files are clean, waives each old use with its reason, and pays the waivers back. The page [Bring a law into an existing repository](../docs/adopt-in-an-existing-repository.md#bring-in-a-may-use-list) gives the steps.

Why: a list that gives warnings is one more switch that a team forgets to turn on, and a list with a waiver on each old use judges every use a change adds from the first day. Each waiver stays in its file and in the JSON until someone removes it. The owner chose the page over a new key on 2026-11-23.

## 167. Doctor reads the uses to name the configuration a reader could not read

Runes tells the caller, through `onDiagnostic`, when resolution consults a configuration file that does not parse (`config-unreadable`). `readUses` collects those diagnostics and returns them as `unreadable`, one entry for each file. `check` ignores them. The `readers` check of `doctor` now reads the uses of the files whose `may_use` list is in force, as `check --full` does, with `cacheWrites: false` so that `doctor` still writes nothing, and prints one line under its row for each file. The row shows `note` and the exit code stays 0. In `--json` the check carries `details`, a list that exists only when it has lines. A reader failure while `doctor` reads the uses makes the check fail with the same message `check` gives.

Why: a file the reader cannot parse leaves every use that goes through it unresolved, and a law that forbids those uses looks kept. `doctor` is the command that says what is wrong with a setup, and it needs no change to the output of `check`. A diagnostic fires only for a file that a use consults, so the lines cost one read of the uses `check --full` would read anyway. An alias that a bundler configuration writes in a form the reader does not follow raises no diagnostic in Runes 1.2.0, so `doctor` says nothing about it, and the page of languages says so.
## 168. The two timed cases of tests 406 to 408 run alone

In tests 406 to 408, the case past the timeout and the case where a child holds the output run after the other cases, one at a time. The other cases run side by side.

Why: these two cases time a run in the test's own process, against bounds of 5 and 10 seconds (`PROGRAM_TIMEOUT_RUN_MS` and `HELD_OUTPUT_RUN_MS` in `tests/numbers.ts`). The setup of the cases beside them and the harness's checks of their runs are synchronous, and they held that process for up to 4.75 seconds on macOS. The held-output case then took 10.4 seconds in Nightly 43807148586 and 10.8 to 12.3 seconds in CI runs 43828039971 and 43838956695 (R-65). Alone it takes about 3 seconds on macOS, and it failed in none of the 25 Nightlies since it runs alone: of their macOS jobs that run the commit set three times, 22 were green and 3 were red on other tests. The tool ends such a call 2 seconds after the program ends, and the bound of 10 seconds stays close to that. A bound raised to fit the shared process would let a longer wait pass.

## 169. A fetch command in a `next:` line is one git fetch or none

The command of `base-unreachable` that fetches a branch or the history (`git fetch [--unshallow] <remote> +refs/heads/<branch>:refs/remotes/<remote>/<branch>`) is written for a POSIX shell, as the `safe.directory` command of `no-git` is. `fetchCommand` in `src/adapters/git/next-steps.ts` prints it only when git's `check-ref-format` accepts `refs/heads/<branch>` and `refs/remotes/<remote>/<branch>`, the remote does not start with a dash, and neither name holds a control character, a format character of Unicode or U+2028 or U+2029. It writes the remote, and the refspec, in single quotes when it holds a character outside the ASCII letters, the digits and `_@%+=:,./\-`. For any other name the line gives `git fetch --unshallow` on a shallow clone and no command on a full one, and the JSON `next.command` holds the same.

Why: the base comes from `--base`, `LAWCHECK_BASE` and now from the variables of the CI service (decision 163), and a branch name can hold `;`, `$(`, a backtick and `&`, which git accepts. The old guard refused only whitespace, quotes and backslashes, so `GITHUB_BASE_REF='x;touch${IFS}pwned'` gave a line that a shell, or an agent that follows `next:`, ran as two commands. Lawcheck itself runs nothing, and only someone who can name a target branch can set the value. The output escapes control characters and format characters, so a command that held one would no longer be the text it was built from; such a name gets no ref. A name git refuses cannot be a branch, so no fetch of it helps.
## 171. The waivers a change adds

`check` against a base reads each changed file at the merge base of `HEAD` and the base, parses its waivers with the rules of the current law, and marks a waiver of the change as added when the base holds fewer waivers of its rule with its reason. Of equal waivers, those whose line the base lacks count as added first. The text output names them in a note under the first line, and the JSON gives each item of `waivers` the field `added`, null where no base was compared. The law-change note no longer lists waivers. A marker in a file that no type takes, or in a file under `ignored`, is not named, because it waives nothing; the law-change note names the pattern of `required` or `ignored` that a change adds or takes off. A file moved to a new path counts its waivers as added.

Why: an agent that cannot fix a breach adds a waiver and ends green, and the owner does not see it. Matching by rule and reason, not by line, keeps a waiver that only moved from being named on every edit near it.

## 172. A waiver at the end of a multi-line import

A waiver after code covers its own line, and a waiver on a line of its own covers the next line. The `forbidden-use` finding of an import over several lines sits on the statement's first line, so a waiver at the end of its last line covers nothing and is `waiver-unused`. The waiver goes on the line above the statement, as `docs/waivers.md` shows for TypeScript and Python.

Why: a waiver that covered the statement it ends would need the statement's extent from the reader of each language, and in Java, Kotlin and C#, where a use can be any type in a declaration, the same rule would let a waiver at the closing brace of a method cover a use in its signature. One rule of two lines is easier to know than a rule per language, and `waiver-unused` already tells the author that the waiver missed.
## 173. Init and doctor say that git ignores the law

`init` writes the law as before when git ignores `.lawcheck/law.yaml`, and exits 0. It then adds a `note:` line to its text output, and in `--json` it starts `next.text` with the same warning; the document keeps its fields. `doctor` shows its `law` check as `note`, with a `next:` line, when git does not list `.lawcheck/law.yaml`. A law that git tracks and `.gitignore` also names is listed, so it gets no note. When `.lawcheck` is a symbolic link to a folder, both pass as before with no note: git lists no file beyond a link, and `git check-ignore` refuses such a path.

Why: a law that git ignores works on the machine that made it and is in no commit, so every other checkout, and CI, has no law and checks nothing. Refusing in `init` would take away a repository's own choice and a global exclude the user may have for good reasons, and a new field would change the schema of `lawcheck-init/0` for a warning. `next.text` is the one field of the document that a person or an agent acts on.
## 174. A script rule's `line` of null means no line

A finding that a script rule returns with `line: null` is about the whole file, as one without `line` is. Any other value that is not an integer from 1 to the number of lines, such as the string `'2'`, a bigint or `1.5`, still makes the rule `rule-crashed`, and the message names the value and says it is not an integer. The reviewer's answer already reads a `line` of null this way.

Why: a rule author who writes `line: null` means no line, and a crash with a message about a range tells them nothing they can act on. The refusal of every other value stays because the line selects which waiver applies, and a wrong line would drop or keep a finding for the wrong reason. This was taken as a technical choice on 2026-11-23, and the owner may reverse it.

## 175. Two verdict objects that disagree read as the fail

When the answer of a reviewer holds more than one object with a `verdict` and one of them is a `fail`, the answer is a fail, whatever else the answer holds and in whatever order: the object that the reading of the answer takes when that object is a fail, else the last of the fails. The first rule keeps the findings of a fail in a fenced block when the model quotes another fail after it. An object inside another object with a `verdict` does not count. A whole answer that is one verdict object, and the same verdict twice, read as before.

Why: a file can ask the reviewer to quote a pass, and a reviewer that reports the attempt and quotes what the file asked for would turn its own fail into a pass if the last object won. The price is a fail that a model quotes in a sentence after a pass, which fails the file with findings the user did not expect. A pass that was wrongly kept is silent and a fail that was wrongly given is visible and one more review away from correction, so the choice errs toward the visible one. This was taken as a technical choice on 2026-11-23, and the owner may reverse it.

## 176. An error after reviewer requests names how many were sent

The first line of a `check` or `try` that ends with exit 2 after it sent requests to a reviewer ends with the count, as the lines of PASS and FAIL do: `lawcheck: ERROR  1 error, 2 reviewer calls`. The JSON document `lawcheck-error/1` gains the key `calls_made` after `errors`, only when the count is above 0. A run that stops before its first request, and one that stops on `file-unwritable`, name no count.

Why: a run that fails after calls has spent what the user pays for, and the same count stands in the other two forms. The key is added to `lawcheck-error/1` and the schema is not raised to `/2`, because a document of a run with no request stays byte for byte as it was, and a reader that ignores keys it does not know reads the new one as it read the old. `file-unwritable` is left out because the run is cut off while other requests may still be in flight, so a count taken then would be too low. This was taken as a technical choice on 2026-11-23, and the owner may reverse it.

## 177. The landing page deploys to Vercel from the released commit, and the card is a picture made by hand

`.github/workflows/landing.yml` deploys the landing page after a green Release run, from the commit that run released, or by hand, as `docs.yml` does for the documentation. Its build job has a read-only token and no secret, checks the built folder with `site/landing/check.mjs` and uploads it. Its deploy job runs in the GitHub environment `vercel`, which only `main` may use, and runs one command on that folder: `vercel deploy landing --prod --yes`. A manual run without its `production` input runs the same command without `--prod`, which gives a preview at an address of vercel.app. The Vercel project is not connected to the repository by Git, so a push to `main` deploys nothing. `vercel.json` sits in the built folder, so the redirects and headers are in the repository.

The card of both sites is `site/landing/public/og.png`, 1200 by 630 pixels and under 300 KB. `node site/theme/og.mjs <archivo.woff2> <mono.woff2>` prints its page from `brand/tokens.json` and `brand/mark.svg`, and a screenshot of that page at 1200 by 630 in Chromium is the file. The landing page names the card in `og:image` with its alt text and in `twitter:card`, and each page of the documentation names the same file by its full address, `https://lawcheck.dev/og.png`. `site/landing/check.mjs` and `site/check-docs-card.mjs` fail a build whose page lacks one of these tags, or whose file is not a PNG of that size.

Why: the deploy job is the only one that holds the Vercel token, and the only program that runs there is the Vercel CLI at the exact version the file names, not anything of the repository or its dependencies. A release deploys the commit it released, not the head of `main`, so the page shows what npm has. A manual run with `production` deploys the head of `main` instead, and only the owner starts one. A preview is the same job without `--prod`, so what a person looks at is what a release would ship. The card is a file that a person redraws when the brand or the finding changes, since drawing it in the build would add a browser to every build of the site. The finding on it is a line of `README.md`, which test 891 checks. When the film has its own card frame, that frame replaces this file under the same name.
## 178. A reviewer rule's companion

The key `companion` of a reviewer rule names an ES module in `.lawcheck/rules/lib/` that exports `companion`. For each file the rule judges, the tool runs it in the runner of script rules, with `file` and `repo` as a script rule's `check` gets them, so `tree()`, `uses()` and `filesOf()` work and the limits of I-runner-1 hold. The module returns a list of paths. Each path must name a file that git lists and that is not binary; any other path, a value that is no list of strings, a throw and a failed load stop the run with `rule-crashed` on the module's file. The files go into that file's prompt as `<context>` blocks after the rule's `context`, in the order the module gives, and a path the prompt already holds (the judged file, a file of `context`, a repeat) goes in once. The frame stays as it was. The review key folds in the returned files with the rule's context, and adds one part, the module's path and text, only for a rule with a companion. The size of the prompt, and so `too-large-to-review`, counts the returned files. Every command that needs a review state runs the module: `check` with or without `--review`, `try` with or without `--dry-run`, and `explain` of a file or of a rule. A change to the key is named in the note of a law change, and a change to the module is named there as a changed file of `.lawcheck/rules/`.

Why: a rule that pairs files, a test with its spec or a handler with its contract, had to send every pair to every file through `context`. The prompt reuses `<context>` because the frame already tells the reviewer what a `<context>` is, and a new frame would make every recorded pass stale. The module decides what the reviewer sees, so it lives where the law lives: a change to it is a change of the law that `check` and the plugin name, and a path elsewhere in the repository could change the reviews without that note. The module's text is in the key so that an edit to it makes the verdicts it fed stale, as the owner's issue asks; a helper that the module imports is not followed, because the files the module returns are in the key anyway. A plain check must know the key to find a pass, so it runs the module, as it runs the script rules; `explain` runs it for the same reason, and the page of commands says so. A rule without a companion gives the key it gave before, so no recorded pass goes stale. Yggdrasil had a companion of its own, and this is Lawcheck's form of it. Krzysztof, 2026-11-23 (translated from Polish): "In Yggdrasil there was something like a companion. Do we have an analogous mechanism for an md rule?"

## 179. The plugin's messages, and a reviewer rule with no reviewer

Every text the plugin's hook hands to the agent or the user is built in `plugin/hooks/lib/messages.mjs`. The message to the user starts with `Lawcheck:`, the name of the tool, where the output of `lawcheck` starts its lines with the command `lawcheck:`. The texts that stand in for the primer name Lawcheck in their first sentence, and a hook that fails prints `Lawcheck plugin:` and the cause on standard error. Every agent gets the same words for the same case.

When the law has a reviewer rule and `.lawcheck/config.yaml` sets no reviewer, `prime` replaces its line about `not-reviewed` with one that says so and asks the agent to tell the user once. The hook finds that line in the output of `prime` by its start, kept in `PRIME_NO_REVIEWER`, and sends the user a message as a session begins. A start whose `source` is `resume` or `compact` goes on with a session whose user has the message, so the hook leaves it out there and keeps no file about any session. A config that Lawcheck cannot read gives the old line, since `check` stops on it anyway.

Why: the hook reads no YAML, and a second reader of `.lawcheck/config.yaml` in the hook could disagree with Lawcheck about what is set, so it takes the answer from `prime`. A change of the wording of that line in `src/output/prime.ts` must change `PRIME_NO_REVIEWER` with it; test S6-5 runs the real `prime` and fails on a mismatch. What the `source` gives up: a session that was opened before the law had its reviewer rule gets no message when it is resumed. The agent still reads the line in the primer. An agent whose input names no `source`, as Cursor, gets the message at every start, a second one of the same session included.

## 180. One read of the uses serves every rule of a run, and no call pays for another rule's read

A run keeps the uses of each file it has read for a rule. A rule's first `uses()` reads, in one batch, the files it judges that no rule of the run has asked for, and a file another rule's batch is still reading waits for that batch. The tool reads in its own thread, so while it reads it cannot take another rule's ask, and that rule's clock would run. The clock of every call therefore leaves out the time any read of the run takes, not only the reads of its own call. The reads of a run take turns, one tree or one batch at a time. A use that reaches a file Lawcheck cannot read fails only the file that holds it, and the files after it in the batch are resolved anew.

Why: the uses of a file do not depend on the batch that reads them (decision 162), so a second read gives nothing new. On a C# repository of 1,062 files, two rules that call `uses()` parsed 2,124 files and took 526 MiB, against 1,062 files and 385 MiB for one rule. While the tool read for the first rule, the first `uses()` of the second waited 3.1 seconds, and its 30 seconds ran. A rule that loops forever while other rules read gets that time on top of its 30 seconds; the 600 seconds of the run still bound it. A read waits for its grammar between the step that names its file and the parse, so a second read let in then wrote its own step, and memory-too-large named the other read's file and rule; the tool parses on one thread, so taking turns costs no time. When a batch failed as a whole on a file that could not be read, every file of the batch in its language failed with it, and the rule that asked first decided what every other rule got for those files. Runes keeps what it has read for a resolver, and a read that stops part-way leaves its entry half built: two TypeScript files importing an in-repo package, with another package.json unreadable, gave the first reader-failed and the second a use that leaves the repository.

Decision [245](#245-a-run-judges-its-files-in-portions) keeps the uses for one portion of the files and no longer for the run.

## 181. A pass beside a doubtful verdict is a bad answer

A pass is a bad answer when an object of the answer holds the key `verdict` twice, or when another verdict object of the answer holds a verdict that is neither `pass` nor `fail`. A fail stays a fail beside either. Only the verdict objects that the reading of the answer counts are looked at: an object inside a verdict object is not one. The bad answer is asked once more, as every bad answer is.

Why: `JSON.parse` keeps the last of two equal keys, so `{"verdict": "fail", "findings": [...], "verdict": "pass", "findings": []}` read as a pass, and an object with `"Fail"` before a pass read as the pass, since `"Fail"` is no fail. Both carry a fail, and a file under review can ask the model to write either. Reading them as a fail would keep findings that the last key had dropped, so the answer is bad and the reviewer is asked again. Promise I-answer-1 names this as a named bad answer, and the object it says the answer reads stays the same. The price is one more request when a model writes such an answer by habit.

## 182. memory-too-large names the rule that asked first

When two rules call `uses()` on the same file, the run reads the file once, for the rule whose request came first (decision 180), and memory-too-large names that rule. Which request comes first depends on how the runners of the rules are scheduled, so two runs of the same check can name different rules. `docs/codes.md` says so.

Why: the step that runs out of memory belongs to one read, and that read served the rule that asked. Naming every rule that judges the file would name rules that never call `uses()`, and naming the same rule every time would need the rules to take turns or to declare their calls before they run. Either costs more than the message is worth: each rule named is a rule that makes Lawcheck read the file, and the fix of the law for the other rule is the same step.

## 183. One hook for Claude Code and Codex

The hook takes the agent after the event, as `--host codex`; without it the hook reads and answers as Claude Code does. `plugin/hooks/lib/hosts.mjs` describes each agent: the command that starts the setup skill, the shape of the answer, and whether the agent shows a hook's message to the user. The texts, the limits and the deadline are the same for both. Codex reads `plugin/.codex-plugin/plugin.json`, which points to `plugin/hooks/codex.json`; there the hook is one command line, because Codex ignores `args`. Codex sets `CLAUDE_PLUGIN_ROOT` for a plugin's hooks, so the command uses it as in Claude Code.

Codex shows `systemMessage` to the user in its window, and `codex exec` does not print it.

Why: one hook keeps one meaning of each case on every agent; a second hook per agent would drift from the first. Codex 0.171.0 passes the names of Claude Code's input (`session_id`, `cwd`, `source`), so the description of an agent stays small. Krzysztof, 2026-11-23 (translated from Polish), on the plugins for Codex, Copilot and Cursor: "All of them".

## 184. explain --tree lists the nodes in a flat list, each with the index of its parent

`lawcheck explain <path> --tree` prints the syntax tree of a file as a script rule gets it from `tree()`: the same reader, the same grammar and the same nodes. The text output shows the named nodes, one line each with the field, the type, the line and, for a node with no named node below it, the first 40 characters of its text; it stops at 12 levels and at 200 nodes and counts what it left out. `--json` gives every node with the keys of a node of `tree()`, but in one list in preorder, where `parent` is the index of the parent and replaces `children`. The command reads no law, and a file that git does not track has a tree too.

Why: node types and fields differ between grammars (`call_expression` in TypeScript, `call` in Python), so an agent that writes a rule from memory names types the grammar does not have, and the rule finds nothing without saying so. A nested JSON tree would break on real code: a generated sum of 5,000 terms is a binary expression 5,000 levels deep, and the output's nested writer fails with a stack overflow between 1,000 and 3,000 levels, while pretty-printing a tree 1,000 levels deep already takes 22 MB of indentation. A flat list stays three levels deep at any depth, its size grows with the count of nodes, and a rule's tree turns into it by one walk in preorder, which the tests do. The tree depends on the path and the text, and for a header of C or C++ on the files git lists in its folder, never on the law, so a broken law or a scratch file that is not committed does not stop an agent from looking. Text past 40 characters, levels past 12 and nodes past 200 would bury the shape an agent needs; `--json` has them all.

## 185. A repository that develops Lawcheck starts its own build with `runner: npx`

The `runner` setting keeps its five values. A repository whose `package.json` names the build it makes as its `lawcheck` program writes `runner: npx`, and the plugin then starts that build. `npx --no-install lawcheck` runs the program that the `bin` of the project's own `package.json` names, from the root and from any folder below it, when no `node_modules/.bin/lawcheck` exists. It does not look at the `name` of the package. With the default `global` runner the plugin looks for a `lawcheck` on the `PATH`, finds none or an installed one, and says nothing. A test in `tests/environments/own-build.nightly.test.ts` runs both with the npm that the machine has.

Why: `npx` already starts such a build, so a sixth value, such as a path to `dist/cli.js`, would add a setting, its checks and its page for a case that has a way. It would not be safer either: with `runner: npx` the repository already decides which program runs, as [Settings](../docs/config.md#runner) says of every value but `global`. The case is rare: a contributor to Lawcheck itself, who builds before every check. The decision holds while npm keeps that behaviour of `npx`.

## 186. Lines end at a line feed, a file with a NUL is binary, and a file with no reader counts whatever its name

Lawcheck ends a line at a line feed, with or without a carriage return before it, and never at a lone carriage return. A use in a file with lone CR line ends is on the line that holds its start in that count, so an import that an editor shows on line 3 is reported on line 1. A file with a byte of value 0 in its first 8,000 bytes is binary, has no type and is judged by no rule, and a file in UTF-16 holds such bytes. `uses-not-read` counts each file of a typed folder that no reader takes by its extension, `tsconfig.json` and `package.json` among them.

Why: a finding's line, a waiver's line, the `lines` of a rule's file and the numbered lines of a reviewer's prompt are one count, and promise I-lines-1 says every finding's line lies inside the file's `lines`. A reader that numbered by its own count would put a finding on a line the file does not have. Runes counts a lone CR as a line end, so Lawcheck maps its line back to its own. The NUL test is the one git applies when it calls a file binary. A file that git shows as binary is binary here, and a UTF-16 file would need its encoding found and converted in every reader, rule and prompt, for a file a repository of code almost never holds. A list of file names that `uses-not-read` leaves out would be a second definition of what a use is, beside the readers; the warning never fails a run, and a `!` pattern in the type's `paths` clears it (docs/codes.md). `docs/languages.md` and `docs/law.md` state all three behaviours, and the tests named S4-9 hold the first two.

Decision [245](#245-a-run-judges-its-files-in-portions) gives documents and data files no `uses-not-read`.

## 187. A pass beside a fail that does not parse is a bad answer

A pass is a bad answer when the answer holds a `"verdict": "fail"` that no verdict object of the answer holds, which is the text of an object that does not parse, such as one with a trailing comma. The key and the word may be written with `\u` escapes, as JSON allows. A pass whose own object holds such text inside it, in a nested object that parses or in a string, stays a pass, since the object read holds it. A fail stays a fail beside it, and a lone fail that does not parse stays "the answer holds no JSON object with a verdict". The bad answer is asked once more, as every bad answer is.

Why: a fail that does not parse is no verdict object, so neither rule of the decision "A pass beside a doubtful verdict is a bad answer" saw it, and `{"verdict": "fail", "findings": [{"line": 1, "message": "m"}],} {"verdict": "pass", "findings": []}` read as a pass. A file under review can ask the model to write that answer, and a model can write the trailing comma by habit. The text is looked for by its key and word, not parsed again, so a fail spelled another way, such as `"Fail"` in an object that does not parse, is not caught. The price is one more request for a pass that stands beside prose quoting a fail that does not parse.

## 188. A fatal exit of git is no-git, not internal

When a git command that Lawcheck runs ends with exit 128, git's own exit for a repository it cannot read, the run ends with `no-git`. The message holds the line git printed, and the `next:` line sends the user to repair the repository until `git status` works. A corrupt `.git/index` is the case that was found. Any other exit of a git command, and a git that ends by a signal, stays `internal`, since it means Lawcheck sent git a call that git does not take.

Why: `docs/codes.md` already names a damaged repository as a cause of `no-git`, and `internal` asks the user to report a fault of Lawcheck, which this is not. Under `doctor`, the check that met the failure shows `fail` with the same message and step, and the run ends with exit 2 as for any failed check.

## 189. A law that cannot be read is a law, so init and doctor do not send the user in a circle

Whatever stands at `.lawcheck/law.yaml` makes that folder the root of the law: a file, a folder, a symbolic link to nothing. The run then says `law-invalid` with the cause, such as `the law cannot be read (EISDIR)`, as it does for a law in a folder it cannot search. `init` finds that law and ends with `already-initialized`, `doctor` shows the `law` check as `fail` with the same cause. Only a missing entry, or one below a path that is no folder, is no law.

`init` also stops with `file-unwritable` when `.lawcheck/.gitignore` is a folder or a symbolic link to nothing, before it writes any file. A regular file or a link to a regular file there is kept as before.

Why: with a folder as the law, `init` said `already-initialized` and sent the user to `doctor`, which said there was no law and sent the user to `init`. A `kept` file that is a folder leaves `.local/` and `config.local.yaml` unignored without a word.

## 190. A rule file is never read through a symbolic link, though the law and the config are

`.lawcheck/law.yaml` and `.lawcheck/config.yaml` are read through a link, and an error about either quotes none of the file. A rule file under `.lawcheck/rules/` is not: a link there counts as no file, and the error `rule-missing-file` names the link and says that Lawcheck reads no rule through one.

Why: the text of a reviewer rule goes into every prompt, and a script rule runs. A link that a repository commits could lead to a file outside the work tree, such as a key in the home folder, and its text would reach the reviewer. The law and the config send no text to a reviewer, and their errors hide the text. Only the message was false, since it said the rule had neither file.

## 191. A name or path is refused as too long by what its system counts

`explain` refuses a name or a path that cannot exist, and it measures it as the system does: bytes on Linux and macOS (255 for a name, 4,095 for a path), UTF-16 units on Windows (255 and 32,767). A name that exists on a system is never refused as one that cannot.

Why: Windows answers that a name that is too long is missing, not too long, so Lawcheck measures it before it asks. Counting bytes there refused a real name of 86 CJK characters, which is 258 bytes and 86 units.

## 192. The primer names the runner's command once

When `runner` in `.lawcheck/config.yaml` is not `global`, `prime` ends its first line with `Start it here as: <the runner's command>` and writes every other command of its text as `lawcheck <command>`, as it does for the global runner. It does not put the runner's words before each command.

Why: the text is fitted to one budget and checked line by line, and the plugin and the docs hand an agent the same lines whatever the runner, so one line says how to start the tool and the agent reads `lawcheck` in every other line as that command. The words of `npx --no-install` before each of the commands in the text would give one text per runner and leave the types and rules the primer lists less of the budget. What is given up: an agent that reads one line alone sees `lawcheck check`, not `npx --no-install lawcheck check`; the first line of the same text tells it how to start the tool.

## 193. init at the top refuses while git lists a law below, even one that serves as a sample

`init` ends with `already-initialized` when git lists a `.lawcheck/law.yaml` below the folder, and it does not ask what that law is for. A repository that tracks a sample repository with its own law, such as one under `tests/`, gets the refusal at its top. `doctor` there names the laws below and sends the user into the folder of one; it does not offer `init`. The user writes `.lawcheck/law.yaml` at the top by hand ([The first type and the first rule](../docs/first-law.md)), and a run in the sample folder keeps using the sample's law.

Why: to Lawcheck a sample and a package of a monorepo are the same thing, a folder with a law of its own, and `init` never starts a law above or below another ([Monorepo](../docs/monorepo.md)). A rule that left some laws out would be a list of paths that someone keeps up. A law written by hand is read like any other, so the refusal takes nothing from the user. Test R-3 holds the refusal, the line of `doctor` and the law written by hand.

## 195. The landing page says when its build is ahead of its release

The landing page takes its sentences from README.md and docs/ of the commit it is built from, and shows the version in package.json. When the Unreleased section of CHANGELOG.md holds text, the footer adds a line: this build also shows text for the next release, so a flag or command it names may not be in the shown version yet. A release deploys from its tagged commit, where Unreleased is empty and the line is absent.

Why: a build of `main` between two releases showed `--strict` under the version alpha.4, which has no such flag, and a reader who tried it got an error. The page cannot read the tag in a shallow clone, so the line follows the CHANGELOG, which every release empties.

## 196. The plugin in GitHub Copilot CLI

Copilot CLI reads `plugin/.plugin/plugin.json` before `plugin/.claude-plugin/plugin.json`, so it takes its own manifest, which points to `plugin/hooks/copilot.json`. There the hook runs `node` with its arguments and `${PLUGIN_ROOT}`, on Copilot's own event `sessionStart`, with the timeout of `hooks.json` as `timeoutSec`. The hook takes `--host copilot`. The text for the agent is a top-level `additionalContext`.

Copilot CLI gives a hook no field for the user. So the message that no reviewer is set joins the text of the session start, with a line that asks the agent to tell the user in its first answer.

Why: one hook keeps one meaning of each case on every agent, as for Codex, and a message the user never sees helps nobody.

## 197. The suite guard reads the tables of the codes and fields, a budget is judged call by call, its report reaches a pipe, and a test number leads names in one file

The three programs of the suite guard that print its report, `tests/guard/cli.ts`, `tests/guard/from-base.ts` and `tests/gate/run.ts`, set `process.exitCode` and let the process end, instead of calling `process.exit` after one large write. When the guard refuses several files of one kind under a folder for the same reasons, the row it suggests for `<folder>/**` carries the approval hash of every change of that kind the folder's path matches, refused or not, as the check of a row on the base computes it, so the row landed as printed passes. The one reader of the numbers a test name leads with is `leadingTestNumbers` in `tests/guard/names.ts`, and the spec map, the guard and the platform selection read them through it, so `tests 3, 4, and 5:` is read alike by all three. Outside `tests/unit/`, a test number leads names in one file; the pairs of number and file that already break this are listed in `tests/contract/shared-numbers.json`, which the guard's ratchet lets only shrink, and `tests/contract/spec-map.test.ts` fails on a pair that is not listed and on a listed pair that is no longer shared.

The guard reads each row of the code table of `docs/codes.md` and of the field tables of `docs/json.md` by its first cell, under its heading, as a promise, matching the rows of one first cell and heading by their text, so no table or row added among them is read as a change: a changed or removed row is `promise-changed`, the owner's kind, and an added row is no weakening. It judges the times a test names from `tests/numbers.ts` one by one, from the largest down, padded with `RUN_BUDGET_MS`, and reads a name written as literals joined with `+`; a new test in a file that loses a test in the same change may not name a larger time than each removed test.

Why: the codes and the fields are what users and agents read in the output, so the owner decides their change as he decides a promise's. A budget compared by its largest time hid a call that rose beside a larger one, a call that fell to the default, a rename and a name built from parts. A report cut at 64 KiB on a pipe lost the reasons of a refusal in a CI log while the exit code stayed right, and a suggested row that the guard refused again sent the owner round the same loop. Two readers of one label had drifted, and with numbers taken from test names a reused number makes a removed test's anchor look unchanged while a twin still carries it. A strict rail cannot hold today, since ten numbers lead names in two or more files, so the list holds them and only shrinks.

## 198. On Windows the orphans of a killed tool end from the first list of processes begun after the kill

When the tool is killed on Windows while a program reviewer runs, the program's root ends with the tool, and what the root started lives on below the root's id. The guard ends those processes only from a list of processes that PowerShell began after the guard learned of the kill, and waits up to 10 seconds for one. When the kill comes while PowerShell still starts, that is its first list: on a Windows runner the first list came up to 6.2 seconds after the guard started it, so the orphans can live longer than 5 seconds after the kill. On Windows, test 67 and the harness's checks of a killed run (harness-6 and harness-8) give the tool `WINDOWS_KILLED_GRACE_MS`, 25 seconds: the guard's 10 seconds of waiting for a list, 10 more for a list of its own when none came (decision 206), and 5 for the kill and the removal of the call's folder. On Linux and macOS they keep `KILLED_GRACE_MS`, 5 seconds.

Why: Windows gives the id of an ended process to a new one soon, and a list is printed after its snapshot ends, so a list begun before the kill can name a process that has since ended and whose id a stranger now holds. Killing from it could end a process that is not the tool's. Node has no way to ask Windows for one process's time of making without PowerShell, and PowerShell is the slow part, so no faster list is at hand. The list starts when the tool is about to call a program (R-74 keeps `doctor` from starting it), and starting it earlier would start PowerShell for runs that call nothing.

## 199. The suite guard reads a time named by its identifier, not only one named in a string

A test or a helper that stops using one `*_MS` number of `tests/numbers.ts` and uses a new, larger one is `threshold-lowered` of its file, though no string names the number. The guard counts the uses of each such name outside `import` lines, per test and for the part of a file outside its tests. A name that is new in that place and holds more than the longest time whose uses fell is a rise. When no use fell, the new name is compared with the longest time the place named before and with `RUN_BUDGET_MS`. A new name that is not larger, and a name that is only imported, is no weakening.

Why: on Windows test 67 and the harness moved from `KILLED_GRACE_MS`, 5 seconds, to `WINDOWS_KILLED_GRACE_MS`, 15 seconds, and the guard passed it, because it read only times named in strings. A time loosened through a name that is new needs the owner's row like one loosened through a number that is raised.

## 200. The check of Lawcheck's own law runs per push on Linux, and on all three systems in the nightly

`tests/acceptance/self-law.test.ts` has no entry in `PLATFORM_TESTS`, so a push runs it on Linux alone, and the nightly runs it on Linux, macOS and Windows (R-80).

Why: a test is listed for Windows or macOS when what it checks behaves differently there, and none of the behaviours of `PLATFORM_BEHAVIOURS` reaches this one. The test clones `HEAD` and runs `check --full` on the clone. The law reads text, `.gitattributes` sets `eol=lf` so the clone has the same bytes on every system, and the reviewer's verdicts hash the text with its line ends normalised to LF (`lf` in `src/core/review/review-key.ts`). The runner of the script rules has its own platform tests, as test 26 has on Windows. What staying costs is a push that breaks the law only on Windows or macOS, which the nightly then finds.

## 201. The places the harness leaves unread, and the path lists every rule runner holds

The harness that compares what a run changes reads four things as unchanged by design, and a change there passes harness-7 and harness-8: the lock files of git (a name ending in `.lock`, in any folder of `.git`), the objects, logs and worktrees folders at the top of `.git`, a `.git` below the top of the repository (a nested repository), and every `node_modules`. The test of harness-7 that writes `.git/objects/stray` holds the objects case. A rule runner receives the sorted paths of every type, because `repo.filesOf(typeId)` of [docs/script-rules.md](docs/script-rules.md) answers for any type, and each runner holds them in its own memory: about 46 MiB at 150,000 files.

Why: a lock is a file git makes and removes inside one command, and Lawcheck runs only commands that read, so a lock left by a run would stop the next write of git in that repository and nothing of Lawcheck's. Objects are content-addressed and only ever added, so a new one changes no file, ref or index. A nested `.git` and a `node_modules` are not the repository's own state: the `node_modules` of a test's repository is a link to the checkout's, and a walk into it would read a whole install on every run. What stays open is a run that writes into one of these four, and no test would say so. The path lists stay because a rule that asks for another type's files is part of the contract, and the 46 MiB of each runner at 150,000 files is inside the 1,536 MiB a run may hold (test 248 runs that size nightly). The cgroup's reclaimable slab that the memory guard counts as free (`withCache` in `src/adapters/machine/capacity.ts`) is held by the R-79 test.

## 202. Signed passes

The law may name signers, each a kebab-case name with an Ed25519 public key of 43 characters of base64url. Under such a law, `check --review` signs each pass with the key in `LAWCHECK_SIGNING_KEY` and writes the line `<hash> <rule> <signer> <signature>`, whose signature covers the text `lawcheck-signed-pass/1 <hash> <rule>`. A pass counts in `check` and in `explain` only when its line names a signer of the law and that signer's key verifies the signature, so a pass stops counting when its signer leaves the law or gets another key. A review that would record passes without the key of a signer stops with `not-a-signer` before its first call. `--review` asks again about a pass that does not count, and it signs only the answers it gets. A law without `signers` writes the lines of alpha.4 and counts every line of a file and rule, signed or not, so no verdicts file of alpha.4 changes its meaning. Lawcheck writes the signing key as `[key]`, and no reviewer program gets the variable. [verdict-provenance.md](verdict-provenance.md) weighs this choice against a CI job that asks the reviewer itself and against a line that names its reviewer.

Why: finding R-38. A line of the file proved that someone wrote it, so a pull request could add passes for its own files, or record them with a reviewer that answers pass to everything, and CI counted them. No reviewer signs its answers, so no line can prove that a model judged. A signature proves that someone the law names recorded the pass, and a check verifies it with the public key alone, so the job of a fork's pull request needs no secret. The second check of the workflow in `docs/ci.md` reads the law of the base, so the base decides who signs. A team that names no signers keeps the trust of alpha.4, as `docs/ci.md` says. The line names the signer, not the key, so a diff of the file shows who recorded each pass. This was taken as a technical choice on 2026-11-24, and the owner may reverse it.

## 203. `check --sarif` writes SARIF 2.1.0 for GitHub code scanning

`lawcheck check --sarif <file>` writes the findings of the run to that file in SARIF 2.1.0, beside the text or the JSON on standard output, which stay byte for byte as they are. The file holds one run with one result per item of `findings`, the debt of `--full` included. A result's `ruleId` is the finding's `code`, its `level` is the severity, and its location is the file's path from the top of the git work tree, written as a URI with `%SRCROOT%` as its base, with `startLine` set to the finding's line. A finding about the whole file gets line 1. `rules` lists only the codes the results hold, each with the `why` of its first finding. The file carries no fingerprints. `check` writes the file only when it ends with exit 0 or 1, and a file it cannot write stops the run with `file-unwritable`. A check of named files refuses the flag with the same usage error as the other flags of a change. The tests validate the file against the OASIS schema and against the copy GitHub's upload action validates with, both kept unchanged in `tests/acceptance/sarif/` with their licences.

Why: a CI step needs the exit code, the text in its log and the file for the upload from one run, and the upload action reads a file, so the flag writes a file and leaves standard output alone; a SARIF log on standard output would also be the one `--json` document whose first key is not `schema`. Code scanning takes each upload of a branch as the whole analysis and closes as fixed every alert the upload lacks. A run that ends with exit 2 judged nothing, and a file with no result would close every open alert, so it writes none and the upload step fails visibly. For the same reason the workflow of `docs/ci.md` writes the file from `check --full --base`: a check of the change holds no finding of a file it leaves alone, so a push to `main` that touches no such file would close the alerts of code that still breaks the law. `--full` keeps the exit code of the change, since debt fails nothing without `--strict`, and the pull request and `main` then upload analyses of the same files. The second check of that workflow, with the law of the base, writes no file, since its findings would replace those of the first. GitHub's page on SARIF requires `startLine`, and the GitLab recipe of `docs/ci.md` already puts a finding of the whole file on line 1. GitHub reads a relative URI from the top of the repository, while the JSON names a file from the folder that holds `.lawcheck`, so the path gains the prefix of that folder. The upload action computes the fingerprint `primaryLocationLineHash` from the checkout when the file has none, and code scanning reads no other fingerprint, so a hash of Lawcheck's own would only disagree with GitHub's. A check of named files has no base and serves an agent, not a CI job.

## 204. Cursor runs the Claude Code plugin, and the hook knows it by its input

Cursor has no plugin of its own here. It loads the plugins that Claude Code installed (`~/.claude/plugins/installed_plugins.json`, those for which `enabledPlugins` holds `true` in `~/.claude/settings.json` for an install for the user, or in the project's `.claude/settings.json` or `.claude/settings.local.json` for an install for that project) and runs their `hooks/hooks.json` on its own events, so the plugin of Claude Code is the plugin for Cursor, with the same marketplace and the same manifest. The hook cannot take `--host` there, because Cursor starts the command that `hooks.json` holds. It reads Cursor from `cursor_version`, which every Cursor input has, and `--host cursor` stays an unknown host. `plugin/hooks/lib/hosts.mjs` holds Cursor beside the other agents, outside `HOSTS`.

What Cursor needs of the hook, each read from Cursor's documentation of its hooks and the code of Cursor Agent CLI 2026.11.22: a start directory from `workspace_roots` when the input has no `cwd`, since Cursor runs a plugin's hook from the plugin's folder; and the message for the user told through the agent, as on Copilot, since Cursor has no field for a message from a hook. Nested `hookSpecificOutput` with `additionalContext` works for the session start.

What no one checked: a session of Cursor with the plugin, which needs a Cursor account (the owner's ruling cursor-jak-claude: no trial, and the docs say what was checked and what was not), the Cursor editor, Windows and the marketplace commands of Cursor. `docs/cursor.md` says so, and the scenario of `tests/docs/cursor.ts` holds those sentences, with tests 970, 971 and 974 for the hook. The tests build the inputs of the hook from the fields that Cursor's documentation and code give them, and no session recorded them.

Why: the owner treats Cursor as compatible with Claude Code plugins, and the code of Cursor Agent CLI loads them, so a second plugin would copy files that Cursor already reads.

## 205. On Windows the guard never ends a tree by its root's id

When the tool is killed on Windows, the guard ends a program's tree only from a list of processes begun after the kill. It ends the processes that list shows below the root that were made after the guard, and, where another process now holds the root's id, only those made before that process. It runs no `taskkill /T` on a root's id. When no list comes within its 10 seconds, it takes one itself with PowerShell and ends from it the same processes. When PowerShell gives no list at all, the guard ends none of the tree.

Why: the root ends with the tool, so by the time the guard acts, Windows may have given the root's id to another process. `taskkill /T` on that id ends that process and everything it started. A search by parent id alone also finds the children of an older process that held the id before the root. An orphan of a killed run left alive is a smaller harm than a process ended that Lawcheck did not start.

## 206. On Windows the guard ends a rule runner only from a list of processes, and waits at most 10 seconds for a list of its own

When the tool is killed on Windows, the guard ends a rule's runner the way it ends a program's tree: only if a list of processes begun after the kill shows the runner's id made at the same time as an earlier list showed it, together with what the list shows below it. It no longer ends a runner by its id. A runner that no earlier list showed is left alone. The guard's own call to PowerShell for a list stops after 10 seconds, and a list that did not come whole counts as no list: the guard then ends nothing from it, removes the call's folders and exits.

Why: a runner is in the tool's job on Windows and ends with the tool, so by the time the guard acts Windows may have given its id to another process, and ending by id ends that process. A PowerShell that never answers would hold the guard, and the folders it is to remove, for ever; a process left alive is a smaller harm than a guard that never ends. The price is that a runner that survived the tool stays alive unless the tool was killed during a call of a program reviewer and a list had already shown the runner. The guard takes no list when no such call is open (the decision on a killed tool with no program call open), and the lists begin just before a run's first call. In a run that calls none, no list ever runs, so the guard ends none of its runners, and only the tool's job ends them.


## 207. On Windows a program is ended by its id only while it runs, and the guard knows when the tool started it

The tool on Windows ends a program reviewer's tree by the program's id only until it has seen the program exit: after that it runs no `taskkill /T` on the id, at the end of a call or when it exits. When it registers a program with the guard, the tool also gives the time it took from its clock just before it started the program, and the list of processes gives each process's time of making in UTC, so the two compare. Below a program that no earlier list shows, the guard ends only what was made at or after that time, and not only after the guard's own start. A process an earlier list shows with the program's id made before that time is an earlier holder of the id: the guard ends neither it nor what it made.

Why: Windows frees a process's id once the tool has seen the process end, and may give it to a new process at once. `taskkill /T` on that id ends that process and everything it started. When the tool is killed before the guard's first list, the guard's own start was the only bound it had on when a program was made, so the child that an older holder of the program's id made after the guard started and left below that id looked like the program's own. The tool's clock and the time Windows records for a new process can differ by a few milliseconds. If the tool's clock is ahead, a child the program makes within that difference of its start is left alive; if it is behind, a child an older holder of the id made within that difference before the program's start is ended. Both are far smaller windows than the guard's whole life, and a process left alive stays the smaller harm.

## 208. Outside Windows a program's group is ended by its number at the moment its end is seen, and never after

On Linux and macOS the tool ends a program reviewer's process group by the program's id while the program runs, and once more at the moment it sees the program exit, for what the program left in its group. It then tells the guard to forget the group, and ends nothing by that number again: not when it cleans up the call, not when it exits, and the guard not when the tool is killed. The tool and the guard keep one entry for each call, with the time the tool took before it started the program, so two calls whose programs got the same id one after the other are released one at a time. Of two such entries, the guard on Windows takes the later time as the bound below the id.

Why: the system does not give a group's number to a new process while any process of the group lives, and gives a free number again only after it has gone through the others. At the moment the tool sees the program exit the number is still the group's, or free for an instant; at the end of the call, after a wait for the program's output, a new group may hold it, and a kill would end that group. With one entry per id, the release of a call whose program had ended removed the entry of the next call, whose program Windows had given the same id, and a killed tool then left that program running. The guard takes the later of two times because what was made below the id before the later program may be an earlier holder's.

## 209. The Nightly runs on demand, twice by hand before a release

The Nightly has no schedule: nightly.yml starts only by a dispatch or a call. Before a release it runs twice by hand on the tagged commit, and both runs must be green. The release workflow counts the dispatched runs of nightly.yml on the tagged commit and stops the release below two green ones.

Why: this is the owner's decision (ruling nightly-recznie-przed-wydaniem). A run every night spent runner time on commits that no release named, while the runs that decide a release are the ones on the tagged commit; two runs there draw two seeds and two orders, so a test with mixed results shows itself.

## 210. The documentation deploys to its own Vercel project, and its old addresses redirect there

`.github/workflows/docs-vercel.yml` builds the documentation as `docs.yml` does and deploys it to the Vercel project `lawcheck-docs`, with the same shape as `landing.yml`: after a green Release run from the commit it released, or by hand, with a preview unless the `production` input is set. Its build job holds no token. Its deploy job runs in the GitHub environment `vercel` and runs the pinned Vercel CLI on the built folder, with the project in the variable `VERCEL_DOCS_PROJECT_ID` of that environment beside the landing page's `VERCEL_PROJECT_ID`. `node site/docs-vercel.mjs` checks that every page of `docs/topics.json` is in the build and writes `vercel.json` into it. That file redirects `/<page>` to `/<page>.html` and `/index` and `/index.html` to `/`, each with a permanent redirect (308), and sets `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`. Tests 1051 to 1053 hold the redirects, the check and the workflow.

`docs.yml` keeps deploying GitHub Pages, and Pages answers `docs.lawcheck.dev` until the DNS record of that address points at Vercel, so the address answers from one host at a time. The Pages site keeps `docs.lawcheck.dev` as its custom domain after the record moves, because GitHub's redirect of `krzysztofdudek.github.io/Lawcheck/<path>` comes from that setting. `docs.lawcheck.dev` is attached to `lawcheck-docs`. The landing project keeps its own redirects of `lawcheck.dev/<page>`, each one hop to `docs.lawcheck.dev/<page>.html`.

What this does not give: GitHub redirects `krzysztofdudek.github.io/Lawcheck/<path>` to `docs.lawcheck.dev/<path>` by itself and keeps the path, so `/<page>`, `/index` and `/index.html` take two hops there (GitHub's, then this project's), and `/` and `/<page>.html` take one. One hop for both forms would need each page to answer 200 on both addresses, and then one of them is not the address the page names.

Why: the owner chose to serve the documentation from Vercel beside the landing page, so each old address lands on its page through redirects that the repository holds, which GitHub Pages cannot do. A page of `docs/topics.json` needs no edit of the redirects. The headers carry no Content-Security-Policy, because the policy of the landing page was not tried on the pages of the documentation.

## 211. On Windows the guard of a killed tool with no program call open takes no list of processes

When the tool is killed on Windows while no call of a program reviewer is open, as in a run that calls none, the guard removes the folders it was told of and exits without starting PowerShell, and ends no process.

Why: only rule runners are left then. A runner is in the tool's job and ends with the tool, and a rule starts no program under Node's permission model, so nothing they started outlives the tool. A list could end nothing, and taking one only delayed the guard's end, and the removal of the folders, by up to 10 seconds.

## 212. A change judged by the law of its base

`lawcheck check --law-from <ref>` judges the change by the law of another commit (the owner's ruling law-from-w-alpha-5, option A of `design/proposals.md`). Lawcheck reads `.lawcheck/law.yaml`, `.lawcheck/config.yaml` and every file of `.lawcheck/rules/` of that commit through git, and the checkout stays as it is. The files judged, and the change itself, are those of the work tree. The workflow of `docs/ci.md` checks a second time with `--law-from "$base"`, in place of the shell lines that checked out the base's law and removed the branch's rules. It still runs that check only when the base holds a law, so the pull request that adds the first law passes.

What a rule of the commit reads: its rule files, its companion's module and any `context` file among the law's own files (`law.yaml`, `config.yaml`, `rules/`) come from the commit; every other file, the rest of `.lawcheck/` and the files a companion returns included, is the work tree's. Script rules and companions load from a copy of the commit's `.lawcheck/rules/` in a folder of `.lawcheck/.local/`, so a rule imports the commit's helpers and the runner still reads only below the root and Lawcheck's folder (I-runner-1). The folder holds a `.gitignore` of `*`, so git never lists it, and the guard removes it if the tool is killed. A rule that reads a file by its path, rather than by import, reads the work tree's copy, `.lawcheck/` included, since its working directory stays the root; the docs say so. A package a rule imports by name resolves from the `node_modules` folders above the copy, which are the work tree's, `.lawcheck/node_modules` and `.lawcheck/.local/node_modules` included, so a pull request can put its own copy of the package there; the docs say so, and `docs/ci.md` lists `.lawcheck/` among the paths a code owner guards. The verdicts are the work tree's `.lawcheck/verdicts`, counted under the commit's law: a pass is keyed by the rule's text, so a pass recorded under the branch's text does not count for the commit's, and only a signer of the commit's law signs a pass that counts. `--review` with `--law-from` records passes under the commit's text, and the `next:` line of `not-reviewed` names that command.

A ref that names no commit, and a commit with no `.lawcheck/law.yaml` at the root's place, stop the run with the new code `law-from-unreachable`. A law or a config of the commit that is not valid stops it with `law-invalid` or `config-invalid`, and the message ends with the ref, since the line it gives is in the commit and not in the work tree. The JSON and the exit codes are those of `check`. When the change edits the law, the note `the law changed in this change; lawcheck check --full ...` is left out, since the law of the change judges nothing in that run, and the line that names the changes reads `note: this change edits its own law, and the law of <ref> judged it: ...`. A check of named files does not take the flag.

Why: a change that takes a rule off a type and breaks it passed its own check with only a note (finding T7). The CI step that caught it changed the checkout, so a git hook or a local run could not use it; one option does the same without touching the checkout, and a pre-push hook can add it. Without the option a check behaves as before, so no change that grows the law and the code together starts to fail.

## 213. The packages of a law judged by --law-from cannot come from the change

Under `lawcheck check --law-from <ref>`, when git lists any file in `.lawcheck/node_modules` or `.lawcheck/.local`, the run stops with the new code `law-from-packages` before any rule runs. The error names the first such file of each folder, counts the others, and its `next:` line says to take the folder out of git and name it in `.gitignore`. The two folder names are compared as a file system that ignores case compares them, since macOS finds `.lawcheck/Node_Modules`, and `.lawcheck/node_moduleſ` with a long s, as `.lawcheck/node_modules`. HFS+ also skips some code points when it compares names, the ones of Apple's Technical Note TN1150 that git skips when it guards `.git` (U+200C to U+200F, U+202A to U+202E, U+206A to U+206F and U+FEFF), so they are dropped before the names are compared, and `.lawcheck/node_\u200cmodules` stops the run too. The error names the folder as git lists it, so its `next:` line works on that folder. The test is what git lists, tracked or not ignored, whether the change added the file or the base already held it.

What this does not cover: the `node_modules` at the root, which the install step fills from the change's own `package.json` and lockfile, a `file:` dependency included, or which the change commits. The workflow of `lawcheck docs ci` starts Lawcheck itself from that folder, so no check of Lawcheck can guard it. `docs/ci.md` keeps `.lawcheck/`, `package.json` and the lockfile among the paths a code owner guards.

The `package.json` files come from the commit. Node resolves a package name equal to the `name` of the nearest `package.json` through its `exports` before it looks in any `node_modules`, and a name that starts with `#` through its `imports`. Above the copy that file was the work tree's `.lawcheck/package.json`, else the root's, so a change that edited either handed a rule of the base a module of its own. The copy now holds the commit's `package.json` at its top, or `{}` when the commit has none, and the commit's `.lawcheck/package.json` when it has one, so the nearest file is always in the copy. A rule of the commit then resolves its own name and its `#` imports as at the commit, and a bare name in a target still resolves from the `node_modules` folders above. A target that leads outside `.lawcheck/rules/` is not in the copy, so the rule stops with `rule-crashed`, where before it loaded the change's file. Node's error names only the file it looked for, by its place in the copy, which the run then removes, so the runner keeps the import and the module that wrote it, and the error names that module and its import as the commit holds them, with the file the import leads to; its `next:` line copies what the module needs of that file into `.lawcheck/rules/lib/` on the commit, since the check of the work tree loads the work tree's file and passes. Any other crash of a rule under `--law-from` names the files of the copy by their paths in the commit, and its `next:` line fixes the rule on the commit and runs the same check again. A link instead of a file at the commit counts as no file. Refusing a change to the `name`, `exports` or `imports` of those files was the other way, and it would stop every pull request of a package that adds an export, while the copy keeps the commit's own `#` imports working (ruling law-from-pakiety-galezi-2 of the jarl, under autonomy-quality).

Why: a script rule of the commit loads from its copy in `.lawcheck/.local/`, and a package it imports by name resolves from the `node_modules` folders above that copy, first `.lawcheck/.local/node_modules`, then `.lawcheck/node_modules`. A pull request that commits its own copy of the package in either folder made the base's rule pass its code, which is what `--law-from` exists to prevent (ruling law-from-pakiety-galezi of the jarl, under autonomy-quality). A code owner on `.lawcheck/` stays a second guard, not the only one. A project that installs the packages of its rules in `.lawcheck/` and ignores that folder loses nothing; one that commits them there must move them to the project's `node_modules` to use `--law-from`.

## 214. On Windows a run waits out a lock folder whose delete has not ended

When a run makes the folder `.lawcheck/.local/verdicts.lock` and Windows refuses with `EPERM` while the name `verdicts.lock` is still listed in `.lawcheck/.local`, the run waits and tries again every 5 milliseconds, as it waits for a lock another run holds, within the same 10 seconds. Past them it stops with `file-unwritable` and `EPERM`, and its `next:` line says that a program still holds the lock open, such as another run or a virus scanner, and to run again once it is closed. When the name is not listed, the run tries once more at once, and a second refusal stops it with `file-unwritable` and `EPERM` and a `next:` line that asks to let Lawcheck make folders in `.lawcheck/.local`. On Linux and macOS `EPERM` stops the run at once, as before.

Why: Windows refuses to make a folder whose name a delete still holds, and a run that lets go of the lock leaves it so for a moment while another run waiting at the lock has the folder or its `pid` open. On windows-latest two processes that took and let go of the lock for 4 seconds met that refusal twice, and a review stopped on it in CI while the run that held the lock let go (R-76). The refusal ends when the last handle closes, so it is a lock being let go, not a folder the user must make writable. Windows gives the same `EPERM` for a folder that the rights of `.lawcheck/.local` deny, and such a folder can pass the probe of `.lawcheck/.local`, which makes a file, not a folder. The listing tells the two apart: the name of a pending delete stays listed until its last handle closes, and a refused new folder is never listed. A run that waited on every `EPERM` would wait the whole 10 seconds before the first call for a right it never gets. The one more try covers a delete that ends between the refusal and the listing.

## 215. What a script rule prints waits until Lawcheck has taken it

The rule runner makes its standard output and standard error blocking before the rule loads. A print returns once the pipe to Lawcheck has taken it, so the runner holds none of what the rule prints. Lawcheck relays it to its own standard error, as `docs/script-rules.md` says. The time a print waits counts toward the 30 seconds of the call.

Why: Node makes those pipes blocking on Windows and leaves them non-blocking elsewhere, where a print that does not fit in the pipe waits in the runner. A rule that prints in a loop, the usual way to debug one, printed faster than Lawcheck relays it: 531 MB printed over 442 files held 1,019 MiB in the runner, and 4 GB ended the run as `memory-too-large` with the machine's memory named as the cause, since the memory guard does not see the runner. A limit on what a rule may print would also have bounded the runner, but it would end a run that Windows already completes and break what `docs/script-rules.md` says, that Lawcheck passes on what a rule prints. With blocking pipes the same 531 MB holds at most 68 MiB in the runner, and the 4 GB run passes. The cost: a print waits while Lawcheck relays what the rule printed before it. The 4 GB run took 7 seconds in all, so a call passes its 30 seconds by printing only when it prints gigabytes; Windows behaves as before. The wait ends once Lawcheck has read the print. Lawcheck reads it whether or not anyone reads Lawcheck's own standard error, so a caller that reads that stream slowly, or only after the run, does not slow the rule. Lawcheck's own process then holds what its standard error has not taken yet, where the memory guard sees it: on Linux, 531 MB printed to a caller that read standard error only after the run held 722 MiB in Lawcheck, and 64 KB of it reached the caller, as before this decision.

## 216. Lawcheck exits once its standard error has taken every line

Lawcheck counts the writes it makes to its standard error for the lines of rules and for warnings. Once the result is on standard output, it exits when the last of those writes has ended. A run that a signal stops does not wait: before the result it ends as `stopped`, and after the result it exits at once with the code of the result it wrote. A run that Lawcheck ends from outside the command, as `memory-too-large`, `step-too-slow` or `internal`, does not wait either: it exits once that error is on standard output.

Why: outside Windows Node writes to a pipe without waiting for its reader, and what the reader has not taken is lost when the process exits. Lawcheck exited from the callback of the write of its result, so a caller that read standard error slower than a rule printed got only the start: a caller that took the stream one second after the result got about 200 KB of 12 MB, and a reader that paused 5 milliseconds after each chunk got 3.4 MB of 120 MB from alpha.4, its last line cut. On Linux the reader of test 1301, a rule that prints 120 MB, keeps up; on a macOS runner of CI it fell behind once, and the test turned red. `docs/script-rules.md` says Lawcheck writes what a rule prints to its own standard error, and a cut line reads as the rule's own output. This replaces the last sentence of the decision "What a script rule prints waits until Lawcheck has taken it": the caller now gets all of it. The cost: a caller that reads standard error only after Lawcheck has ended, with more waiting than a pipe holds, waits forever, as it does with any program that writes to that stream in its own time. The wait does not hold a signal up, since a person who stops a run wants the process gone more than the rest of what a rule printed; the code of a result already written whole stays true, so that exit keeps it, where exit 2 would contradict the PASS or FAIL on standard output, and `docs/codes.md` gives `stopped` to a run stopped before its end. The wait does not hold a limit up either, because the command still runs when the guard of memory or of a step ends the run: while Lawcheck waited, the run would grow past the memory that ended it, and a command that then reached its end would write a second result. A rule that printed 1.5 GB over three calls, to a caller that took standard error 15 seconds after the result, gave `memory-too-large` and then the report of the check on standard output, with exit 1. Lawcheck still holds what its standard error has not taken, where the memory guard sees it.

## 218. A pull request runs Node 24 alone, and a group with no test has no job

CI runs Linux on Node 24.0.0 and on the newest Node only outside a pull request: on a push to `main`, in the verify of a release and in a run started by hand. A pull request runs the newest Node 24 on Linux, Windows and macOS. A new push to a pull request cancels the run of the push before it; no run on `main` and no verify of a release is cancelled or made to wait, since each is a concurrency group of its own. The nightly groups that `tests/harness/sets.ts` declares empty (security, docs, corpus, coverage, live, mutants) have no job, and `weekly.yml`, which held only the mutants job, is gone.

Why: every push ran 28 jobs, 9 of them the Linux shards on three Node versions, against an account limit of about 20 jobs at once, and a pull request waited up to 143 minutes behind runs that a later push had already made useless. A fault that only Node 24.0.0 or the newest Node shows now turns `main` red after the merge, not the pull request; the release still cannot ship it, since its verify runs all three. The six jobs ran no test and stood green, which reads as a check that passed. A contract test refuses a job for a group declared empty, and asks for one as soon as the group leaves that list, which `tests/contract/discovery.test.ts` forces when the group gets its first test.

## 219. The weekly run installs the plugin in the newest agents

The job `weekly plugin install` of `.github/workflows/weekly.yml` runs three times, with the newest Claude Code, Codex CLI and GitHub Copilot CLI from npm. Each agent adds the marketplace `krzysztofdudek/Lawcheck` and installs `lawcheck@lawcheck-marketplace` from it. `tests/harness/agent-install.ts` compares what the agent then holds with a checkout of `main`: the version and the skill it lists, and every file of `plugin/` in the folder it installed. The hooks are compared by the agent's own list where it has one: `claude plugin details` in Claude Code and `hooks/list` of `codex app-server` in Codex. Copilot CLI has no command that lists hooks outside a session, so there the installed hook files are what is compared. Claude Code also runs `claude plugin validate` on `.` and on `./plugin`. Each agent starts with an empty home and with `PATH` and `HOME` as its only variables, so the run uses no token and calls no model. A red run means that the newest agent no longer takes the plugin, or that it changed how it lists it. It is the one job of `weekly.yml`: the file, gone with the `mutants` job under the decision "A pull request runs Node 24 alone, and a group with no test has no job", comes back for it, and the `mutants` job stays out.

After the install the program starts one session of the agent against a stand-in model, a server on the same machine that keeps the request and refuses it (`tests/harness/agent-session.ts`). The first request that carries the prompt must hold the text of `lawcheck prime`, so a plugin without its start hook, or a newest agent that no longer hands the hook's text to its model, is red. Each agent gets the address and the word `stand-in` for a key, so there is still no sign-in, no account and no real model. Codex asks a user to trust a plugin's hook before it runs it, and the session passes `--dangerously-bypass-hook-trust`, so this does not show that step. The release gate runs the same command with the package of its run.

Why: this is the owner's decision (ruling wtyczka-w-nowych-agentach). The agents release on their own days, so one of them can stop taking the plugin with no commit here. An exit code is not enough to see it: Claude Code 2.1.332 installs a plugin whose hooks file names an event it does not know, exits 0 and drops that hook.

## 220. On Windows the guard ends nothing made below a program's id after it learned the tool had ended

When the tool is killed on Windows and a list of processes begun after the kill no longer shows a program's root, the guard ends below the root's id only what was made before the moment it learned of the tool's end: the moment its poll found the tool gone, or the moment its input closed. This holds whether that list shows the id free or held by another process. It adds to decision 205, by which the guard ends below a root whose id another process holds only what was made before that process. A root that the list still shows, made at the same time as before, keeps its whole tree within the guard's reach. What a living process of the tree made after that moment is ended too.

Why: the root is in the tool's job and ends with the tool, so the root made nothing after the tool's end. A process that Windows gives the root's id afterwards can start a child and end before the guard's list, which begins at least half a second after the poll and can take 20 seconds more. That list shows the child below the root's id, with the id free or held by a third process made later still, and by decision 205 alone the child counted as the root's and was ended. Windows does give such an id again: on a Windows runner a new process got the id of a program that had just ended after 758 to 3,483 further starts of a process, in 11 rounds of 12, and in each of the 11 the guard, reading a list that showed the new process with the id, ended a child made below the id after the poll. The guard's clock and the time Windows records for a new process can differ by a few milliseconds (decision 207), and the poll finds the tool gone up to a quarter of a second after its end. A child that a stranger makes below the id within that time is still ended, and a child the root makes between the poll's finding and the root's own end is left alive. Both windows are far smaller than the wait they replace, and a process left alive stays the smaller harm.

## 221. The law-change note says when a `may_use` list got wider, and past five items it puts what may loosen the law after what its words say loosens it

An item of the note says which way a `may_use` or `waivers` change went. `widens may_use of the type x by y` is a list in force that names a type the old list did not reach, `widens may_use of the type x to any file` is a type left with no list in force, and `reads waivers in the type x` is a type whose waivers count again. Lawcheck compares the lists in force, so a type that drops its own list is read by the list it then takes from above, and a type under one that the old list named is not new. A type that moved in the same change counts as reached when the old list reached it in either law, and its move is an item of its own. Every other change of the two keys keeps the words `changes may_use of the type x` and `changes the waivers of the type x`, and can let the type use or waive nothing more.

When a change to the law has more than five items, the note of `check` shows them in this order: the items whose words say that the law got looser; then the items whose words name no direction and may loosen it (a changed `paths` or `content`, a moved type, a changed or removed file of `.lawcheck/rules/`, a `.lawcheck/law.yaml` it cannot compare); then an added type; then the rest. An item counts as loosening when the change it names can by itself make a check accept a file that it refused, or leave a file unjudged. A changed `why`, `context` or `companion` does not count, because it makes the recorded passes stale, and neither does `.lawcheck/config.yaml`, because no recorded pass depends on it.

Why: in alpha.5 `changes may_use of the type x` was the same item for a list that grew and a list that shrank, and no pattern matched it, so a widened list stayed in the count. Both laws are in hand when the item is written, so the item can say the direction, and the order is then exact for `may_use` and `waivers`. The direction cannot be told for `paths` or `content` without judging every file, so those items stay in a second group. Put in one group with the rest, five changed `paths` that narrow could push `takes the rule y off the type z` into the count, since the group keeps the order of the items. An added type comes after the second group so that a change which adds five types and changes a `paths` still shows the `paths`. The price: a script that matched `changes may_use` in `scope.law_changes` no longer sees a widened list under those words, and past five items of the first two groups, one that does loosen the law can still stay in the count. `--json` lists them all.

## 222. The reviewer of one machine, and what a pass holds

Each key of the `reviewer` section is taken from the first place that sets it: its variable (`LAWCHECK_REVIEWER_PROVIDER`, `LAWCHECK_REVIEWER_MODEL`, `LAWCHECK_REVIEWER_TIMEOUT`, `LAWCHECK_REVIEWER_TEMPERATURE`, `LAWCHECK_REVIEWER_MAX_CHARS`, `LAWCHECK_REVIEWER_PARALLEL`, `LAWCHECK_REVIEWER_MAX_CALLS`), then `.lawcheck/config.local.yaml`, then `.lawcheck/config.yaml`, then the default. This is the owner's ruling nadpisania-env-i-local. Five choices go with it.

- A place that sets `provider` takes no `model` and no `temperature` from a place below it. A model name is written for one provider: with `claude-code` and its model committed, a `config.local.yaml` that names `copilot-cli` would otherwise start `copilot` with a model of Claude, and no key of the file can unset it.
- `config.local.yaml` takes the `reviewer` section alone. The plugin reads `runner` from `config.yaml` without a YAML parser, so a `runner` in the local file would be read by Lawcheck and not by the plugin. It is `config-invalid`.
- A `config.local.yaml` that git tracks is `config-invalid`. Tracked, it reaches every checkout, which is the job of `config.yaml`. Under `--law-from` a change could also add one and set the reviewer over the config of the base (decision 212).
- Under `--law-from` the variables and an untracked `config.local.yaml` stand over the commit's `config.yaml`. They are the machine's and not the change's: a pull request cannot put an untracked file or a variable into a CI job. A change can still track the file under a name that a file system which ignores case reads as `config.local.yaml`, or make `.lawcheck` a link or a repository of its own, where git tracks no file inside it. `check --law-from` stops on both with `config-invalid` before any reviewer is called. It reads the names as git lists them, as it does for the package folders (decision 212).
- A pass in `.lawcheck/verdicts` depends on no provider and no model. Its key holds the frame, the rule, its text, its context and the file. A pass that the reviewer of one machine records counts everywhere, and a change of reviewer leaves the kept answers in place until `--again`.

Why: a pass that held the model would make every pass of a developer with another reviewer `not-reviewed` in CI, so the setting of one machine would be of no use to a team. Who may record a pass is what `signers` decide (decision 202). `doctor` and `explain --rule` name the place of each value, because a variable left in a shell otherwise changes the reviewer without a word.

`prime` and the plugin's message count a reviewer from any of the three places. Their wording still names `.lawcheck/config.yaml`, where a team sets the reviewer.

## 223. The lines of src/ no test reaches are a list to read, with no threshold

Once a week the Weekly workflow runs the commit set with Node's own record of what ran (`NODE_V8_COVERAGE`) and writes the lines of `src/` that ran in no process, by file, as `coverage-list.md`: on the page of the run and as an artifact. The job fails only when the list cannot be made. A red test does not fail it, and the list then says the run was red. No percentage is computed and nothing is compared with a floor.

Why: sabotage held 35 entries in 14 of the 49 files of `src/`, and nothing said how much of the rest any test ran. Faults of the process guard on Windows were found by reviewers who read the code, not by tests. A floor in percent was left out on purpose: it is met most cheaply by a test that runs a line and asserts nothing. The list only points at places to read, and a place that matters gets a test and a sabotage entry, which does prove that a fault turns a test red.

The list reads the build, since the tests run `dist/`. It makes the same build once more with source maps, in a temporary folder, to name lines of `src/`, and refuses a `dist/` that differs from it. A copy of the build that a test runs from another folder counts by its name under `dist/` and its length. Four limits are written into the list itself: a line counts as reached when any part of it ran; a process that is killed writes no record; the run is on Linux, so a line that only Windows or macOS runs is listed; and the rule runner, which Lawcheck starts with an empty environment and no right to write, writes none, so a file of `src/runner/` is counted only where a test loads it itself.

## 227. The release gate moves from the release before, and each publish is followed by an install from npm

Two checks stand around a release. Before the tag, the nightly test `tests/environments/upgrade.nightly.test.ts` installs the release before the candidate from npm, lets it work in two repositories, and then runs the candidate there. The candidate must ask the reviewer nothing for the passes and the kept failure it finds, leave `.lawcheck/verdicts` as it was, and print what it prints in the same repository without those files; the reader cache of the older release must change no output. After the publish, the job `published` of `release.yml` calls `published.yml`, which installs the new version from the registry on Linux, macOS and Windows and runs `tests/environments/published.ts`: the version, the page of the quick start, and its five steps with the outputs the page shows.

- The release before is the version npm calls `latest`. Every alpha and every stable release moves that tag, and the gate runs before the candidate is published, so no file of the repository has to name a version. A prerelease that is not an alpha, such as a beta, is published under a tag of its own and leaves `latest` where it was, so the release after it is compared with the last alpha or stable release. On a run after the publish, `latest` is the candidate, and the test then compares it with itself.
- The same file holds that both versions report the same findings of script rules and the same waivers for one repository, and it runs the session start of each version's plugin, for each of the three agents, with the other version's program on `PATH`. The plugin and the program are updated apart.
- The script reads the quick start inside the installed package, not the one of the checkout. The outputs it expects are then those of the version that runs, and the same script checks any version on npm when `published.yml` is started by hand.
- A red `published` stops nothing, since `npm publish` cannot be taken back. It makes the release run red, and the fix is a new version.

Why: no test ran a new version on the files an older one left, so a user of the older release would have been the first to learn that the new one does not read them. And `release.yml` tested the commit, packed it apart and published the tarball; nothing installed what the registry then served, with the dependencies npm resolves on that day.

## 224. CI judges only the change, and `--full` is a deliberate audit

CI judges the change alone, with the plain check of the job in `docs/ci.md`. `check --full` is a deliberate audit of the whole code, run on purpose. It is not a step for every change, for a person or for CI. The pages that describe CI, the plain check and `--full` say so, and so do the setup page and the setup skill, which run `--full` to prove a candidate law.

Why: people then see findings only about what they change. Without the sentence, the choice read as an accident, and the setup page, which runs `--full` several times, read as if every later change needed it.

Two places run `--full` inside a job. A root commit has no base, so the script judges every file. The recipe for GitHub code scanning is optional and audits the whole code on each run: code scanning takes each upload as the whole analysis and closes every alert the upload lacks, so a file written from a check of the change would close the alerts of every file the change leaves alone. The page says that the recipe is that audit, and that the job without it judges only the change. The recipe was kept as it is rather than moved into a job someone starts by hand, since moved, its alerts would be only as fresh as the last audit.

## 225. A cancelled run skips its merges, and its required check still runs

In `.github/workflows/ci.yml` the three merge jobs run `if: ${{ !cancelled() }}` and the job `commit set` runs `if: always()`. A merge still runs when a shard of its run failed or was skipped, and is skipped when the whole run is cancelled. `commit set` runs in a cancelled run too, finds jobs that are not green and fails.

Why: with `always()` on the merges, a run that a new push to a pull request cancelled still started its three merges and then `commit set`, and the run of the new push started no job until they ended. In one pull request a merge of the cancelled run waited for a runner for three minutes, and for 3 minutes 33 seconds nothing ran for the new push. `commit set` keeps `always()` because it is the one required check, and GitHub counts a skipped required check as passed. The cost: the new run still waits for that one short job of the cancelled run.

## 226. The law that judges a change in CI is the team's choice

`docs/ci.md` gives three choices: the change's own law, the law of the base through `--law-from`, and both. It says what a choice of one law misses, and it tells a coding agent to ask the user before it writes the job. `docs/agent-setup.md` says the same for a CI job that the user asks for. Neither page picks one for the user.

Why: each choice misses something or costs something, and which of those matters depends on how a team changes its law. With the change's own law, a change can loosen the law and break it at once, and can add a signer of its own. With the base's law, a change can tighten the law and break it at once, and can break the law file, after which every check by the base's law stops, the check of the fix included. Both catch all of these and cost a second run.

The workflow on the page still runs both. The page needs one whole file that runs as it stands, the tutorial film shows that file line by line, and a job built from it misses nothing the other two would catch. Each other choice replaces the last five lines of its step, and a test runs all three as written. The lines for the base's law alone fall back to the change's own law when the base holds no law, since otherwise the pull request that adds the law would stop with `law-from-unreachable`.

`--base` and `--law-from` stay apart: `--base` chooses the files of the change and has a default, and `--law-from` chooses the law and has none. No variable or setting turns `--law-from` on, so a job judges by the base's law only where its script says so.

## 228. The printed changelog is cut to the length of a page

`lawcheck docs changelog` prints at most 30,000 characters, the bound of every printed page but `codes`. A longer changelog prints its first section whole, which is Unreleased in the repository and the newest release in a package. Then it prints each older release whole while the page stays within the bound, and stops at the first release that does not fit. One line then names the whole changelog: `docs/changelog.md` in the installed package and the page of the site. The page's last line, which names the next page, stays last, as on every other page. `CHANGELOG.md` and `docs/changelog.md` keep every release, and `--json` gives the page whole.

Why: every change a user sees adds an entry, so the changelog passed the bound with the entries after alpha.5. The two ways to stay under it were both worse. Entries shortened to fit lose facts a user needs before an upgrade. A higher bound makes Claude Code return the output as a file with its first 2 KB, and the agent then reads the newest entries last or not at all. A reader of the changelog wants the newest release first, so the oldest releases are the part to leave out.

What this does not give: the first section is never cut. A first section longer than the bound prints whole and breaks the bound, and test 129 then fails. That failure is the signal to rewrite the section, which the release does anyway.

## 229. A run parses a file once for every rule that reads its tree

In one run, the first call of `tree()` on a file parses it, and every later call on that file, from any script rule or companion, gets the tree of that parse. Until now each call parsed the file again, so a file that five rules read was parsed five times, and all those parses ran one after another in the tool.

A kept tree is found only under the path of its file and only for the same text, so a call with another text under that path is parsed for itself. A parse that failed is not kept. The kept trees take at most a third of the memory a run may hold (512 MiB where the run may hold 1536 MiB). Once they reach that, a further tree is parsed for each rule that asks, as before, and the trees already kept stay. Nothing is kept between runs: the next run reads each file from disk and parses it again.

Why: a tree depends on the path and the text of its file and on nothing of the rule that asks, and a run reads each file once, so the shared tree cannot differ from a fresh parse. On a repository that moved from Yggdrasil, 23 rules asked for 12,228 trees of 2,411 files, and those parses were about half of the 17 s of `check --full`. The bound keeps the trees of a very large repository from ending the run with `memory-too-large`; nothing is dropped from the kept trees, because each rule goes through its files in the same order and the pool of rules starts later rules from the first file again, so the first trees kept are the ones asked for most.

Not built: a store of rule results between runs. It is the only speedup looked at that could give a stale result, and the check of a change already takes 0.3 s there.

Decision [245](#245-a-run-judges-its-files-in-portions) keeps a tree for as long as its portion. The bound stays for a portion of very dense code.

## 230. The script rules of a check go through few runners, one whole rule after another

A check started one Node process, a runner, for each script rule. It now starts one runner, which takes one whole rule after another, each rule over all its files in order. While rules still wait, more runners start: one more after 75 ms, then twice as many after each further 75 ms, never more than the processors the run may use. `lawcheck try` and the unit of one rule keep a runner of their own. The count of processors is Node's, or the share of processor time a cgroup gives the process where that is smaller, since Node counts 14 processors in a container limited to one.

Three things keep what a rule had in a process of its own, with no promise changed:

- Each rule loads its own copies of the modules it imports. The URL of a rule's module ends with `?rule=<id>`, and the runner gives the same ending to every file that module imports, so two rules that import one helper do not share its state. An import that already has a query gets the ending after it, and one with a fragment before the fragment. An import that already ends with another rule's id gets the id of the rule that imports it instead, so a rule cannot reach another rule's live module by naming that rule's ending. `import.meta.url` of a rule holds that ending, in every runner and in `try`; the paths made from it do not change.
- A runner takes the next rule only when the rule before it left nothing a later rule could meet. After the last call and the wait of 2 seconds for work left running, the runner compares what it recorded before its first rule with what it finds: work still running, the own properties of every global, of its functions, their prototypes and its plain objects (of a global that Node defines through a getter only the getter), the same of `Buffer`, the exports of every built-in module the rule reached, the methods of `console`, the functions of standard output and standard error and of each prototype the two inherit from, a callback that takes uncaught exceptions, the count of hooks added for the loading of modules, whether source maps are on, the variables of `process.env`, the working directory, the listeners on the process object, the count of loaded CommonJS modules and the bytes printed. Any difference ends that runner after the rule, and the next rule gets a fresh one. A lazy global that a rule only read counts as a difference too, which costs a runner and nothing else.
- Only findings are taken from a runner that rules share, and a rule that passed its 30 seconds there, since no other rule runs in that runner while it does and a second run would make the user wait twice. After a throw, a wrong return, a failure in the background or an ended runner, the rule runs once more in a runner of its own, and that result is the one reported. A rule that was the first of a fresh runner is not run again: that run already was a run of its own. What it prints in that second run is dropped, because the first run printed it as it came. The findings of a rule count toward the limits of the run once, when the rule has ended.

Why processes and not threads: measured in a container with Node 24 on 3 and on 6 processors, with the runner's start and its sandbox and one empty rule each, a worker thread for each rule costs the same processor time as a process for each rule. Eight rules took 0.16 s as processes and 0.19 s as threads, 100 rules 2.2 s and 2.0 s, and the wall time was 20 to 40 percent worse with threads. The cost is the JavaScript realm each rule gets, not the process around it, so only fewer realms lower it. Threads in the runner would also need Node's flag `--allow-worker`, for which Node prints that it could invalidate the permission model, and promise I-runner-1 rests on that model. So the sandbox stays as it was, and a rule still may start no worker thread.

Why not every rule of a thread in one realm with files spread across threads: a failure in the background could then name no single rule, one rule could change what another returns, and a rule would see only some of its files. That changes promise I-rules-1.

What is left: a rule can change something the runner does not compare, and a later rule of that runner meets it. Two fresh reviews found these: a property set on a method of a built-in prototype, a change two levels inside a built-in module (`util.inspect.defaultOptions`, `fs.promises`), a value set through a setter (`events.defaultMaxListeners`, `process.exitCode`), a property on a class inside a built-in object (`Intl.NumberFormat.prototype`, `WebAssembly.Memory.prototype`), a property on a global that Node defines through a getter (`crypto`, `performance`) and a mark of `performance`, a subscription to a diagnostics channel, and the state of a module imported by a `data:` URL. No ordinary rule does these, and the page of script rules names each. Each would need a comparison of its own place or a copy of a URL that is no file, and a missed one costs a rule that a later rule of its runner can see, not a wrong finding of a rule that leaves nothing. Five were closed because closing each is one comparison or one line: write replaced on a prototype of standard output or standard error, an import by another rule's ending, a property of `Buffer`, a hook added for the loading of modules, and source maps turned on.

Memory: a busy runner that rules share holds about 120 MiB, where the mostly idle runner of one rule held far less, so four of them stopped a check under a limit of 800 MiB that the code before finished. A run now has at most as many runners as half of its spare memory holds at 160 MiB each, the spare memory being what the system can give at the start less twice the reserve of the memory guard. In a cgroup, what it can give counts the page cache and the reclaimable slab of the cgroup as free, as the kernel takes them back before it ends a process: right after a checkout and `npm ci` they filled 973 MiB of a container limited to 1,400 MiB, and a run that counted them as used started one runner and no thread and was slower than the code before. Asked for memory by the guard, the run goes on with one rule at a time, each in a runner that ends with it, and the rules the other runners were judging start again.

Measured on vscode 1.96.0 (4,133 typed files) in a container limited to 3 processors, a check of one file: under 100 script rules 1.4 s and 3.9 s of processor time before, 0.44 s and 0.8 s after; under 8 rules 0.33 s and 0.69 s before, 0.28 s and 0.45 s after. The same JSON document comes out before and after.

Decision [245](#245-a-run-judges-its-files-in-portions) gives a rule the files of one portion after another, so "one whole rule after another" holds within a portion.

## 231. The trees script rules ask for are parsed on a pool of threads

A rule that asks for the tree of one of its files will most likely ask for the next ones. When 8 files or more are left to parse, the tool hands the file and up to 31 files after it to a pool of worker threads, at most as many as the processors the run may use, and every rule takes the trees from there. A check of a few files starts no thread, and a run with one processor has no pool. Once the kept trees have reached their bound, nothing is parsed ahead.

The pool has at most 4 threads, since each holds a JavaScript realm and the grammars it loaded, and it parses ahead only files with the ending of the file a rule asked for, so a repository of many languages with a few files each starts no thread. A file goes to an idle thread that has parsed its language, else to a new thread.

The memory guard reads the memory of the whole process, so it cannot tell which of several files parsed at once grows it. While the run keeps trees or has threads, the guard asks the reader to give them back instead of ending the run. The run then collects what it gave back, keeps no tree and parses each file for the rule that asks, one at a time, as it did before trees were kept. For 3 seconds after the ask the guard ends the run only if it has grown by 64 MiB since the ask, since the memory given back leaves the process a moment later. A reader that grows inside one call cannot answer the ask, and that growth ends the run within milliseconds under the step that names its file, as before.

The kept trees and the threads are sized by the memory the run has: the bound of the kept trees is a third of what a run may hold, counted from the limit of the cgroup where that is less than the machine, and never more than a quarter of the spare memory; the threads are at most as many as a quarter of the spare memory holds at 96 MiB each, and a pool needs two, so a run with less than 768 MiB of spare memory, which is less than 1 GiB that the system can give, starts no thread. Measured in containers with 4 processors on vscode 1.96.0 with 8 rules on each file: under 800 MiB the code before took 30 s and this 31 s, under 1,000 MiB 30 s and 29 s, and under 600 MiB the code before stopped with `memory-too-large` and this finished in 34 s, each with the same bytes of output. So a container with little memory gets the speed of before, and the gain needs about 1.5 GiB that the system can give. A parse that takes more than 5 seconds in the pool, and a thread that fails, end the pool too. Every file then goes through the tool's own parse, one at a time and under the step that names the file and the rule, where `memory-too-large` and `step-too-slow` name the file as before.

Why: after the tree is parsed once, parsing was still most of `check --full`, and all of it ran on one thread. On vscode 1.96.0 with 8 script rules on each file, 3 of which read the tree, `check --full` took 30 s on 4 processors and 33 s on 1 before, and 5.8 s and 17.6 s after. Its processor time on 3 processors fell from 34 s to 20 s. Its peak memory rose from 0.45 GiB to 1.1 GiB, most of it the kept trees.

Decision [245](#245-a-run-judges-its-files-in-portions) keeps a tree for as long as its portion. The bound stays for a portion of very dense code.

## 232. A run ends the command's worker before it exits

A run writes its result from the main thread and then exits. Until now it called `process.exit` while the worker that ran the command still lived, and Node ended that worker from inside the call. Now the run ends the worker first and calls `process.exit` once the worker has ended, or after 1 second if it has not.

Why: `process.exit` joins the worker from native code, where the main thread no longer serves V8, and a worker that holds the heap of a large check takes a moment to end. A compile of V8 on a background thread of the main thread could meanwhile wait for the main thread to collect its heap, and `process.exit` then waited for that thread forever. The run had written its whole result and never exited; SIGTERM did nothing, and only SIGKILL ended it, so a CI job would wait for its timeout. A backtrace of the hung process showed the main thread in `NodePlatform::Shutdown` joining a V8 worker thread, which waited in `CollectionBarrier::AwaitCollectionBackground` under `ConcurrentBaselineCompiler`. On Node 24.22.3, `check --full --json` of vscode 1.96.0 under 18 script rules (8,297,021 bytes) hung this way in 4 of 6 runs of the code before (884ef9d0) and in 3 of 3 runs of the published 0.1.0-alpha.5, each with 4 processors, and the same code with only this change exited in 8 of 8. The code that shares runners hung in none of 4 runs here and of 22 in a review, but it too called `process.exit` while the worker lived, so it only met the wait less often. With the worker ended first, `process.exit` has no worker to join, and the main thread serves V8 until then.

Not taken: Node's flag `--no-concurrent-sparkplug`. It removes the one background compile seen here, but other background work of V8 waits for the main thread in the same way, and a flag of V8 set at run time changes the Node of the user's process for what a run does not need. The 1 second is for a worker that does not end: the run then exits as it did before.

Decision [254](#254-a-run-ends-by-itself-and-does-not-call-processexit) replaces the call of `process.exit` and the 1 second. The worker still ends first.

## 233. One whole green Nightly before a tag, and a Nightly of chosen parts counts for nothing

The release workflow asks for one green whole run of nightly.yml, started by hand, on the tagged commit. This replaces the two runs of the decision "The Nightly runs on demand, twice by hand before a release" and of "Windows blocks a release"; the rest of both stands. In that run the commit set runs once on each system.

A dispatch of nightly.yml takes three inputs: `jobs`, `tests` and `os`. With none of them every job runs whole. `tests` reaches `tests/run.ts` as `LAWCHECK_ONLY`, which narrows each run to the named tests and takes the variable out of the environment of the tests it starts, so a test that starts the runner itself is not narrowed. The job `chosen` refuses inputs that would leave a job or a test out without a red. A run with any input takes a run name that begins `Nightly of chosen parts`, a run with none takes `Nightly, whole`, and the release workflow counts only runs of that second name.

Why: this is the owner's decision. A second whole run and repeated rounds of the commit set cost more time than the faults they were meant to show were worth, and proving one fix must not take a whole run. A skipped job does not turn a run red, so GitHub reports a run of chosen jobs as a success like a whole one. The run name is what the list of runs says about the inputs of a run, so the release workflow can tell the two apart with the one request it already makes. A name it asks for exactly leaves out every run whose workflow file did not set it.

## 234. A test that fails only its time budget runs once more alone

A test fails when it takes longer than its budget (harness-6). In the first run of a round of `tests/run.ts`, a test whose only failure is that budget passes with a mark the harness gives it, so node still judges the rest of its file: another test, a describe, an error or a rejection after a test ended, an exit code, a process killed after its tests. Once a test of a file has failed, node folds those into one failure of the file and reports nothing more of them.

When node and the reporter end that first run green, the runner runs each marked test once more, alone: one process, that one test, and nothing else of the run still going. When every one of them passes there, the run counts each once, as passed, lists it under "slow under load" with both times, and stays green. When one of them is red there, the run is red. When anything else of the first run failed, the run is red and no marked test runs again. A test red on an assertion, or on any other check of the harness, never runs again, even when it also took longer than its budget. A deadline that a test asserts, such as the hook deadlines of R-86, is an assertion, so it never runs again either.

With a recording (`LAWCHECK_RECORD`), each marked test's outcome joins the events of the shard as one event of its own. `tests/harness/merge.ts` judges the merged events with the reporter, which counts a marked test as passed only when its green second run is recorded, and as red otherwise.

`LAWCHECK_TEST_BUDGET_MS` lowers the budget of every test of a run to that many milliseconds and never raises one. The tests of the second run use it for a made-up test that misses its budget in a moment.

Why: this is the owner's decision (the owner's ruling drugi-przebieg-rozstrzyga), and his row of the threshold kind in tests/weakenings.md approves this change of what a budget means. On the macOS runner of the Nightly, test 1410 took 21.0, 21.2 and 23.4 seconds against its budget of 20 seconds, and every assertion of it passed. A budget missed under load turned the release gate red with no fault in the product. A test that really got slower misses its budget again when it runs alone, so the second run tells the two apart.

Not taken: a budget for test 1410 set from its measured macOS times. It fixes one test, and the next test that misses its budget under load turns the gate red again. Not taken either: judging a late test from its failure. Node then hides the other failures of its file, and a green second run turned them green.

## 235. The README, the landing page and the front page of the docs do not name Cursor

This replaces the part of decision 204 that says the README and the landing say what was checked for Cursor and what was not. The README, the landing page, the front page of the docs and the GitHub description name no Cursor at all. `docs/cursor.md` stays, with the hook's support for Cursor and the list of what no one checked, and the CHANGELOG keeps its entry. The rest of decision 204 holds.

Why: Krzysztof, 2026-11-27 (translated from Polish), on the drafts of the README and the landing page: "You do not mention that we did not test Cursor." No session of Cursor has run the plugin, so the pages people read first claim nothing for it, and a sentence that Cursor was not tested reads as a claim about it.

## 236. 0.1.0 is released without a Nightly, and the gate returns after it

The release workflow of 0.1.0 has no job that asks for a green whole Nightly on the tagged commit, and the tag of 0.1.0 is laid without one. For 0.1.0 alone, this sets aside decision 233 and the part of decision 91 that holds a release to a green Nightly. Once 0.1.0 is published, the job returns as it was, with its tests, and every later release needs its green whole Nightly again.

Why: Krzysztof, 2026-11-27 (translated from Polish): "We do a release without alpha. 0.1.0 without Nightly. We just bump the version AS-IS." The code of 0.1.0 is the code of 0.1.0-alpha.6, whose tagged commit had its green whole Nightly. 0.1.0 changes the version, the install lines that named `@alpha`, the pages people read and the setup skill, which the agent may now start itself. His row of the kind `ci-changed` in tests/weakenings.md approves the change of release.yml.

## 237. No film on the public pages for now

The README, the landing page and the docs site show no film. `film/published.json` lists no chapter and no loop, so the landing page has no tutorial section, no page of the docs site carries a chapter, and the site build downloads no file of a release. The text of every page stays. The hero, the animation the landing page draws, stays too. After a release, its GIF of the hero is the one film the README may show at its top, once it is attached to that release and `node film/publish.mjs` lists it. The tools of `film/` and their tests stay in the repository, so the films can come back.

Why: Krzysztof, 2026-11-27 (translated from Polish): "I think I don't want films." Picking the option to remove them everywhere: "2 for now, we will think the topic over another time." The option label is not his wording.

## 238. A sabotage entry that only follows its code to another file needs no row

The suite guard passes a changed entry of `tests/sabotage/list.json` with no row when nothing but its `file` changed, the old file no longer holds its `find` text or is gone, and the new file holds that text once. Every other change of an entry is `sabotage-changed` and needs a reviewer's row, also when the entry moves and its `find`, `replace` or test changes too.

Why: an entry names its file, so a file of `src/` that moves takes its entries along. The list has 83 entries, and each needed a row of its own that said only that the code had moved. The break and the test that must catch it stay the same.

What it gives up: the guard does not check that the text in the new file came from the old one. If the code is deleted and the same text stands once in another file, an entry pointed there passes the guard. The nightly run of the list still plants the break there, and it is red unless the entry's test fails.

## 239. On Windows the guard takes an id for the tool's own only while the tool surely held it

On Windows the tool tells the guard three more things. It gives the time at which it sees a reviewer program end, before it lets go of the program. It gives a time at which it ran when it registers a program. And it takes a rule runner back when it sees the runner end by itself. The guard looks at the tool every 25 milliseconds, where it looked every 250, and keeps the last time at which the tool surely ran: its last look that found the tool, or a later time the tool gave.

A program's id counts as the program's from the start of the program until the tool saw it end, or else until the tool was last known to run. When the tool is killed, a process with that id made later is a stranger, whichever list shows it, and the guard ends neither it nor what it made. Of the processes below that id whose parent has ended, the guard ends only those made in that time. A program that both lists show still running keeps its whole tree within the guard's reach. This time replaces the moment that decision 220 names, at which the guard learned of the tool's end. A rule runner and what is below it are ended only when both lists show the runner, made before the tool was last known to run, and a process whose time of making a list does not give is left alive.

Why: Windows gives no process the id of another while a handle to that one is open. Node holds a handle to each program it started, and closes it only after the listeners of the program's exit return (`deps/uv/src/win/process.c` and `lib/internal/child_process.js` of Node 24). So while the command's worker runs, the id can become a stranger's only after the tool told the guard of the end. When the tool is killed, it can only after the tool itself ended. Before this decision the guard did not know of either moment. A tool killed in the up to 2 seconds between a program's end and the end of its call left the guard with a program that had ended, and the guard ended the process that had its id by then, with its children. A process that took the id between the tool's end and the guard's next look was ended the same way, and so was the child of one that had ended since. Trusting only the lists begun before the tool was last seen was considered and left out: a list takes a while to print, so one begun in the tool's life can still show a process made after it, while the time of making says whose the process is in any list.

What it gives up: a process that a program started after the tool was last known to run, and before the tool's end, stays running when the program has ended with the tool. That is a window of about 25 milliseconds, and longer when a busy machine keeps the guard from looking. It is also longer in the first call of a run in which nothing started the guard before, such as a rule runner. The guard starts just before the program there. Its first look comes only once Node has started it, and the start of its first list then holds the next look back. Until the first look the guard knows only the time the tool gave when it registered the program, so a tool killed by then leaves running what the program started after that time. Before, such a process was ended. The two clocks still differ by the few milliseconds of decision 207. A process left alive stays the smaller harm.

What stays open: a run that a signal or a limit of the run stops. The main thread ends the command's worker first, and Node then closes the worker's handles to its programs and runners and runs no listener of their exit. The main thread lives on until the worker has ended. A program that still runs keeps its id through that time. The id of one that has ended is free, and the guard hears of no end and still sees the tool run. A stranger that takes the id in that time counts as the program, so once the tool is gone the guard ends the stranger and what it made. The same holds for a rule runner.

## 240. Windows and macOS run before a release, not before a merge

On a pull request and on a push to `main`, `ci.yml` runs the commit set on Linux alone, with its other jobs as before. The required check `commit set` accepts the jobs of Windows and macOS skipped, and says that both run before a release. `release.yml` calls `ci.yml` for all three systems on the commit of the tag, and packs and publishes only after every job of it succeeded, so a red or missing system stops the release. A run of CI started by hand runs what its input `systems` asks for, all three by default, and Linux with every choice, so that no run of `commit set` passes without it. This sets aside what "A pull request runs the newest Node 24 on Linux, Windows and macOS" says of Windows and macOS in an earlier decision.

Why: this is the owner's decision, 2026-12-22. Ordinary runs are on Linux.

What it gives up: a fault that only Windows or macOS shows is found before the release and no longer before the merge, so it can stand on `main` for days.

## 241. A pull request runs the listed tests inside their own process, and every other run on the built program

The test files that `INSIDE_FILES` of `tests/harness/inside.ts` lists run the tool in the process of the test: `lawcheck()` calls `run()` of `src/app/run.ts` with real doors in place of starting `dist/cli.js`. A pull request runs them so. A push to `main`, a release, a run of CI started by hand and the Nightly run them on the built program, on every version of Node and every system they have. The weekly coverage list, which judges nothing, follows the list of files. The switch is `--started` of `tests/run.ts`, or `LAWCHECK_TOOL_STARTED=1`. The list starts with the tests of `explain`, `init` and `prime`, and it may only grow. The tests of start, stop, limits, output and installation are not on it.

Why: starting the tool costs most of the processor time of these tests, and they ask what Lawcheck decides and prints. The same test files run both ways, so nothing is written twice. The owner agreed on 2026-12-22.

What it gives up: a fault that only the built program shows, and that no test off the list catches, turns up on `main` and not on the pull request.

## 242. The marketplace names the plugin of the last release by its tag

`.claude-plugin/marketplace.json` names the plugin as the folder `plugin` of this repository at the tag of the last release, a source of the kind `git-subdir` with a `ref`. Before, it named the path `./plugin`, and Claude Code, Codex and GitHub Copilot CLI took the plugin from `main`, while the program came from npm at its release.

The text of the entry describes the plugin of that tag, which is the one people get, and not the plugin of `main`. While the Unreleased section of the CHANGELOG holds text, test 152 holds the entry to the text of the last release. The version commit empties that section, and the test then asks for the text of the plugin it releases. `tests/expected/examples.md` holds both texts.

Three checks hold the tag. Test 152 is red when the `ref` is not `v` and the version of `package.json`, so a version commit cannot leave it out. The job `pack` of `release.yml` publishes nothing when the `ref` is not the tag of the release. The job `plugin` of `ci.yml` is red when GitHub has no tag of that name.

The version commit is tagged on its branch and merged after its release ([CONTRIBUTING.md](../CONTRIBUTING.md#before-a-release)). While `main` names a tag that is not there, a new install fails in all three agents, and an update fails and leaves the installed plugin as it was. Codex 0.179.0 also remembers the commit of `main` it tried, so it takes the new release only after `main` moves again. `claude plugin validate` accepts a tag that does not exist, so it does not see this.

The three agents were tried on 2026-12-22 against a copy of the repository: Claude Code 2.1.355, Codex CLI 0.179.0 and Copilot CLI 1.0.129. Each installs the plugin of the tag from this one entry. So do Claude Code 2.1.290, Codex CLI 0.171.0 and Copilot CLI 1.0.105. The documentation of Claude Code and of Codex describes `git-subdir`. The one of Copilot CLI describes only `github` and `url`, each with a `path`, and Copilot CLI takes `git-subdir` as well. Codex does not find a plugin with a `github` source, and Claude Code ignores the `path` of a `github` or `url` source and installs the whole repository as the plugin.

Who has the plugin from the path keeps it and installs nothing again. At the next update, Codex and Copilot CLI replace its files with those of the tag. Claude Code compares versions, so it keeps the files it has until the next version.

The job `weekly plugin install` installs both plugins: the one of `main`, from a marketplace whose entry names the folder of the checkout, and the one of the release, from GitHub. Copilot CLI loads a local marketplace in place, so there the first shows that it takes the plugin and the second that it copies its files. This replaces what decision 219 says of the marketplace and of the comparison with `main`.

Why: a change of the plugin that needs the next version of the program reached people before that program did.

Not taken: a branch `release` that the release workflow moves after the publish. The entry would then never change, and Codex reads the plugin again only when `main` moves, so an update right after a release would keep the old plugin. The workflow would also need the right to write to the repository's branches.

## 243. The plugin has one hook, the session start, and the gate of the repository checks the code

The plugin runs once, when a session of the agent starts. It hands the agent the output of `lawcheck prime`, which tells the agent to run `lawcheck check` itself. The plugin checks no file: not after an edit, not at the end of a turn. It sends no agent back, records no turn, keeps no file and has no setting. The code is judged by the gate of the repository, a git hook or a CI job that runs `lawcheck check` ([CI and git hooks](../docs/ci.md)). There is no switch that brings the checks back.

The word `session-start` stays in the command of the hook, though it is the only event. A session opened with the hooks of an older plugin still calls the other events when the files of the plugin change under it, and it then gets an error that names the event, and not the primer at every edit.

A state file that an older plugin left stays where it is, in the `sessions` folder of `CLAUDE_PLUGIN_DATA` or of `lawcheck-plugin-<user id>` in the temporary directory. Nothing reads it, and no code looks for it.

The trial of the plugin with live agents went with the checks. Four of its arms measured them, and the thresholds of the fifth, the whole plugin, rested on them. It had recorded that the session start handed the law to the agent in 10 of 10 sessions of Codex CLI 0.171.0 and in 10 of 10 of Copilot CLI 1.0.105; `git show ee4fbdd0:tests/agent/result-codex.json` and `result-copilot.json` beside it hold those sessions. In each of the 20 the agent also ran `lawcheck check` itself, with the checks of the plugin on beside it; in the 20 sessions with no law and no plugin, none did. No trial has run the plugin with the session start alone, and nothing repeats what these showed. The tests feed the hook the inputs those sessions recorded, and the weekly run installs the plugin in the newest agents.

Why: Krzysztof, 2026-12-22 (translated from Polish): "The hooks go, in my opinion. Lawcheck wired into the gate (each one does its own scope) settles the matter." The check after an edit saw only the edit tools of the agent, and in 19 of 20 sessions the agent wrote its files through the terminal. Every rule ran again at each edit and each end of a turn, on code that was not finished, and the gate judges the whole change anyway.

What it gives up: a repository with the plugin and no gate is checked only when the agent or the user runs `lawcheck check`. The CHANGELOG says so first, and the pages of the plugin point to the page that sets up a gate.

## 244. One gate on the exact commit, before its tag

`release-gate.yml` takes the place of the Nightly. It runs once, by hand, on the commit that goes out, and holds everything heavy: the whole commit set on Windows and macOS, the last release beside the candidate, planted faults, new seeds, other versions of git, the limits, the shipped deadlines, the plugin in three agents, and the package installed on three systems. [tests/README.md](../tests/README.md#the-release-gate) lists the parts. This replaces decision 233, ends the exception of decision 236, and sets aside what decision 240 says of `release.yml` and of the input `systems` of `ci.yml`.

- **One package.** The gate builds and packs once, and every part tests that build. `release.yml` finds the green gate of the tagged commit, compares the sha256 of its package with the one the gate judged, and publishes that file. It builds nothing and tests nothing.
- **Linux is read, not repeated.** The gate asks for a green run of `ci.yml` on the same commit, started by a push or by hand. The version commit stands on a branch `release/**`, so `ci.yml` runs on the push of those branches too. On that push the job `plugin` does not ask for the tag of the marketplace, because the tag comes only after a green gate. On a pull request and on `main` it still asks.
- **The verdict comes from the list of parts.** The last job compares the jobs of its run with `tests/release/parts.ts`, so a part that was skipped, cancelled or never made is red. It leaves the artifact `release-gate` only when the run counts for a release, and `release.yml` asks for that artifact. A run of chosen parts has another title and another name of its last job.
- **The newest answer counts.** Of several whole runs on one commit, `release.yml` takes the newest and no other. A red, cancelled or unfinished one stops the release although an older one is green, because each run draws new seeds and may find what the older one missed. Inside a run only the last attempt counts, so a part of an earlier attempt never vouches for the package of a later one.
- **A rehearsal is the same command.** When npm holds the version of the commit already, the run is a rehearsal: what a release still needs is a note, and the run counts for no release.
- **A Mac of the owner can stand in.** GitHub sometimes has no Mac. `tests/release/macos-set.ts` runs every macOS part on a Mac, with the package of the run, and leaves the mark `macOS set` at the commit. The last job takes the mark only for a macOS part that got no machine.
- **The code of the gate is guarded as the workflow is.** The suite guard counts `tests/release/*.ts` as CI, so a change there needs the owner's row.

Why: this is the owner's decision, 2026-12-22. The commit set ran again after the tag of every release and stopped none, for 7 to 11 minutes each. Of the 61 red jobs in 62 whole Nightlies of November, two showed a fault of the product.

Whether the code changed after one of the four points was run is told by [decision 257](#257-the-four-points-are-written-by-one-command-with-a-hash-of-what-each-checked).

What it gives up:

- the commit set in shuffled order, so a test that leans on what another left is found only when the order changes for another reason. It says nothing of a release;
- the commit set on Linux inside the Nightly, which was a second run of what CI runs on `main`;
- the second run of the commit set after the tag, on all three systems;
- Windows and macOS in a run of `ci.yml`. The gate runs them alone with `-f jobs=commit`, and then the whole set, not the tests that `PLATFORM_TESTS` names.

`PLATFORM_TESTS` chooses no run any more. It stays with its guards until 0.2.0 is out.

Not taken: to carry the green parts of one commit over to the next when nothing in them changed. It saves a few minutes of machines, and needs a mechanism that can be wrong. Worth another look when the gate takes more than 25 minutes.

## 245. A run judges its files in portions

A run takes the files it judges in path order and cuts them into portions of 8 MiB of their size on disk. A file over 1 MiB is a portion of its own. For each portion the run reads the texts, runs the script rules and the companions, judges the uses, reads the waivers and takes the state of each review. Then it lets the texts, the trees, the uses and the companion files go. For the whole run it keeps the paths with their types, the names that Java, Kotlin, C#, Ruby and Rust files declare, and the findings. The 8 MiB are a constant and no setting.

What it changes in earlier decisions:

- 74: the limits of 512 KiB, 16 MiB, 1,048,576 lines, 128 MiB and 384 MiB go. The memory of the run is the limit, and an error names the file that is too much for it.
- 162 and 180: one read gives the uses to the rules and to `may_use`, for one portion at a time. The declared names are read once, before the first portion that needs them.
- 186: a document or a data file, by a list of endings, gives no `uses-not-read`.
- 229 and 231: a tree lives as long as its portion. The threads of the pool give the uses and the names of a file with its tree, so one parse serves the rules and `may_use`. The pool takes files up to 192 KiB. A thread has a heap of 192 MiB, where 104 MiB hold the densest text of that length, because V8 ended the whole process, and not the thread alone, when 5 MiB of C# outgrew a heap of 96 MiB. The command parses a longer file itself. A thread whose parse takes more than 5 seconds ends alone, and its file gets a thread of its own.
- 230: a rule judges its files of one portion after another, in path order and one at a time. It may get them in more than one runner, and a long file leaves fewer runners at once.

A typed file has no text, so no list of files can hold their texts, and the steps of a portion have a type of their own in the law. The cut goes by the size the first look at each file found, so a file that no longer fits is read only with its own portion. The run reads a file more than once this way: its first bytes for the type, its text in its portion, its names for five languages, its text again for the prompt of a review. So it remembers the size of each file and the times its content and its entry changed. When a later look finds others, or no file, the run ends with `file-changed`. It compares numbers and no hash, because a hash would read every file whole at the start. Before a review is sent, the run also works out the key of its verdict again from the texts just read, and ends when it differs, because a pass outlives the run and a pass for a text the reviewer never saw would hide a breach for good. Anywhere else, a change of the same size within one tick of the file system's clock is not seen: the findings of that one run can then mix two versions, and nothing of them is kept. Not seen either is a file that changes after its portion was judged; the answer is then true of the version that was read.

Why: a run held every text, most trees and notes on every use until its end, so its memory grew with the repository. On t3code (8,041 typed files, 94.4 million characters) a law of 139 types and 18 rules ended with `memory-too-large`. In a trial without limits it took 1,832 MiB and 45.9 s. In portions of 8 MiB, under the limit of 1,536 MiB, it took 1,214 MiB and 33.9 s, with the same 27,793 findings. With one parse of each file it took 12.7 to 16.2 s. Portions of 2 MiB peaked at 1,119 MiB, of 4 MiB at 1,081, of 8 MiB at 1,072 and of 32 MiB at 1,489, so smaller ones save nothing and larger ones cost memory. Each number is one run on a computer that did other work beside some of them.

The lines of a file still come to the runner with its text at each call. Made in the runner when a rule first read them, they saved no time in checks of every file of guava and t3code, and the runner that held the most rose from about 148 to 206 MB on guava and from about 130 to 225 MB on t3code.

A file has no limit of its own but the longest text Node can hold (536,870,888 bytes). Three things bound a hostile one. The memory of the run is read every 5 ms, and the error names the file when that file took more than a quarter of the limit. The read of one file ends after 30 seconds, counted for a file over 8 MiB by the command itself, because a command that waits for a thread looks alive. And the longer a file, the fewer runners judge it at once, since each holds the text and the tree of its own: half of the spare memory is shared out at 160 MiB for a runner and 512 bytes for each character of the longest file of the portion, and past 1 MiB one runner judges at a time and ends with the portion, from the moment a rule asks for the tree or the uses. The rules beside it then give up and run again after it. Until that moment its rules run side by side, and each character counts 48 bytes, because a text of lines of two characters took a runner 47 bytes for each and the command 37 while it sent them. The copies the command sends at once take at most half of what the run may hold, so 3 rules judge a file of 4.5 MB at once, 2 a file of 8 MiB, and one a longer file. One runner at a time made `check --full` of 6,794 files, 18 of them long and most of those data, take 1.8 times as long as 0.1.0. An error on memory still names the file, because a long file is a portion of its own and all its rules hold that one file. When such a run comes near its memory before a rule has asked for the tree, the rules at work give up and run again alone, so the error names the rule too. 512 bytes is what a runner held for a file of statements of two characters whose tree a rule walks, the most nodes a text was found to have.

The limits hold in a small container too. Without a setting a run may hold 1,536 MiB, or the memory of the machine less 256 MiB where that is less, which leaves room for the first process of Lawcheck and a runner. It was 85 percent, and a run at 1 GiB was then killed before it could say why. The limit of a container, and of a cgroup above the process, counts as the memory of the machine. The guard does not wait for memory the run gives back once the system has less than 64 MiB left. V8 copies the list of a file's lines as it grows, up to a gigabyte in one step that nothing can end, so a file whose list would not fit ends the run before the list is made. A runner makes the nodes of a tree for a rule at about 7 MiB a millisecond, and at 1 GiB the system killed about half of the runs before the watch could end them. So the nodes are counted first, and a tree that would take more than the system has left, at 320 bytes a node, is not sent. A runner holds 250 to 310 for each node of a large tree. Where a tree took more than half of what was left, the next rule gets a runner of its own, because the first one keeps the room. A run that ends for its memory waits for none of its threads: it puts a shell that exits with 2 in its own place, because the threads took a hundred megabytes more in the 15 ms after the error was printed, and the system killed the run. Node aborts when the shell cannot be started, so the run looks for `/bin/sh` first, and without it, or where Node may start no program, it ends like any other run. And a thread that runs out of the JavaScript heap Node gives it ends the run with `memory-too-large`, because `reader-failed` would let a rule pass the file.

A file is parsed once in its portion. It is parsed once more, for its names alone, when it is Java, Kotlin, C#, Ruby or Rust, no cache holds its names, and a file of an earlier portion needs them. What a parse found is held under the path and the text it read, for one portion, so it never answers for another text, and the grammar and the settings are those of the run. The uses cross from a thread as bytes, because the objects took 505 MB for the 951 files of Newtonsoft.Json, and they are resolved one file after another. Where threads read many files, their answers are taken in the order of the paths, so the first failure is the same each time. The threads that read uses and names start once 1 MiB of code waits for them, because a thread takes about a quarter of a second to start and load its grammar, and a check of fewer files was over sooner without one.

`memory` in `.lawcheck/config.yaml` is the way out for a file that needs more: a whole number of MiB, at least 512. The number says what the repository needs, so a machine that has less takes 85 percent of its memory, or what a small machine leaves, and the run goes on. Refusing there would stop a repository on every smaller machine, though most changes there need little. `doctor` prints the limit in force and what set it. `config.local.yaml` does not take the setting and no variable sets it, because the cut already fits each machine. The next line of `memory-too-large` asks the user to raise it and names what this machine allows, and names a machine with more memory once the run holds that much. It no longer says to narrow the types for a whole run: portions let their files go, so fewer files need no less memory. `explain --tree` reads the setting too, and takes the default when the settings do not parse, since it prints a tree for a broken law as well.

The parser's WebAssembly memory ends at 2 GiB whatever the setting says. Its runtime then aborts and is of no use for any later file, so the run ends with the name of the file. A rule that was told only that the file has no tree could pass it.

Documents and data files, told by a list of endings, are in no count of files whose uses nobody read. Files of a language without a reader stay counted, apart from the debt, because nothing in them breaks the law. An ending that is not on the list keeps its warning, so a language Lawcheck does not know is never passed over in silence. `doctor` counts code files, other files and ignored files apart: `3 of 6 files have a type` said nothing about the code.

Why not one file at a time: that needs a process for each rule or a fresh load of each rule for each file, and both cost far more than a portion does.

What it gives up: a rule that keeps something from one file for the next, which docs/script-rules.md forbids, happens to work when one runner judges all its files, and can miss findings in a repository of several portions.

## 246. A finding the change did not bring does not block

Where a rule finds something in a changed file, the same rule judges the text that file had at the merge base, and Lawcheck compares the two lists. A finding is old when the base held the same file, the same rule or code and the same message; the line does not count, and equal findings are counted. An old finding is debt: a warning, and an error only under `--strict`. This holds for script rules, `forbidden-use`, `untyped-file` and the codes of waivers. Reviewer rules stay as they are.

- **Today's law judges both texts**, so a new or stricter rule can be enforced from its first day, and what it finds in old text is debt. Under `--law-from` and `--law`, the law they name judges both.
- **A number may only fall.** A finding may hold `amount`, where larger is worse, and its message holds `{amount}` in the place of the number. It is old when the base held the same message with the same or a larger amount.
- **A moved file keeps its old findings.** An added file and a deleted one are the same file when at least half of the lines of the longer one are in both. Lawcheck compares the texts itself, because git's own answer differs before and after `git add`, and a check gives one answer in both states (I-git-3). The old text is judged at its old place, with the type it has there, so a move under more rules is no way around them. Where the law of the base gave the old place a type and today's law gives none, the type of the new place stands in.
- **A rule that can read files itself is not compared.** It reads the work tree whichever text it judges, so a catalogue changed with the code would make a new finding look old. Its findings block as before, and a note names it. The next section says how it is known.
- **A rule that fails on the old text alone does not end the run.** What it finds in that file counts as new, and a note says so.

What counts as equal, moved and new:

- **Pairs.** Findings are equal when they have the same file, rule or code and message, and both or neither give an `amount`. An old one covers one new one, whose amount is the same or smaller. As many new ones are covered as any pairing can cover. Where one of several must stay new, it is one on a line the base did not have; among those the smaller amount, then the later line. A new finding names as the number before the largest old amount no new one took, and each old amount is named once, so a new finding may have none.
- **Lines of a moved file.** Counted are the lines that hold a letter or a digit, without the comment and blank lines the file starts with, and equal lines as often as they stand. A licence header and closing braces so make no two files alike. At least three such lines must be shared. A copy that keeps every line also counts with fewer when it keeps its name. A file with no text moves nowhere. A file that a sparse checkout leaves out was not deleted, so a copy of it is a new file.
- **Ties.** An exact copy goes first. Then the larger share, the same folder and name, the same name, the more shared lines, and the first path. Each file takes part in one move.
- **A bound.** A line that more than 50 deleted files hold names no candidate, and an added file is compared line by line with 8 deleted files at most, chosen by their rarest shared lines, folder and name. A moved and edited file past that bound counts as new, which is the stricter answer. Exact copies are always found.
- **What is kept of a text.** A hash of the whole and one number for each counted line. Whoever reads the texts lets each go before the next, so the comparison adds no text to what a portion holds.

How the old texts are judged:

- **In portions, as the texts of today.** They are cut at 8 MiB, one parse gives the tree and the uses, the longer a file, the fewer runners judge it, and one over 8 MiB is read by a thread that ends with it (decision 245). A text that a reader or a rule cannot take, for its time or its nodes, ends no run: the texts beside it are judged again one by one, and only its own findings count as new. The watch on the memory is the exception. It cannot tell an old text from one of today, so a run that passes its memory on an old text ends, and the error names the file.
- **After the whole run.** The rules judge every portion of today's texts first. The old texts then go through portions of their own. So a fault on an old text takes nothing from the run, and the answer does not depend on which other files the run had: a check of the change and `--full` ask for the same pairs in the same order.
- **In runners of their own.** A rule's module stays loaded in its runner. A rule that remembers what it said of a path would give the old text the answer of today, and a new finding would look old. No runner that saw a text of today judges an old one. What a rule prints there is dropped.
- **On the one clock, with a budget of their own.** The 600 seconds of the script rules hold for both texts together. The old findings are counted apart. Past that count none is compared.
- **How a rule that reads files is known.** The runner sees each module that a rule loads, by a static or dynamic import, by `require` in a package or through `createRequire`, and by `process.getBuiltinModule`. A short list names the modules of Node that give no way to a file. Any other one counts as a read, and so does `node:module`. A module outside `.lawcheck/rules/` and `node_modules/` counts too, because a list of names under `src/` is a catalogue like one read through `node:fs`. So do an import that finds no file, a loader of Node that a CommonJS module calls by itself, `process.loadEnvFile`, `process.chdir` and a hook for the loading of modules. Standard input is an empty stream that opens no file. One read on an old text is enough for the whole run. A read on a text of today alone is not one: the answer for the old text then still came from that text alone.

Where the old text cannot be known, its findings count as new and a note says why: a rule that crashes or runs out of time, a text over 16 MiB, one that a filter, `ident` or an encoding keeps in another form, one that the clone does not hold, and one that does not parse where the new text does, when the rule asked for the tree or the uses. A rule that finds nothing in a broken tree would else hand its finding to the base. Line endings are compared as the commit holds them, since a checkout changes no more than that.

A `forbidden-use` names the file it reaches. When that file moved, the old finding is read with the new path, so moving a folder leaves its old uses debt. Lawcheck does not rewrite the message of a script rule.

An `untyped-file` is new when the law of the base gave the file a type, at its old place for a moved file. Today's law alone would call it old: judged by a law that no longer takes the file, the old text had no type either. A change could then take a file out of the reach of its rules, edit it and pass. A law of the base that cannot be read leaves the finding new, and a note says so. Under `--law` and `--law-from`, the law they name is the one measure for both texts.

Where a new finding says what an old one did but for digits, and nothing says the old message any more, a note names the rule once: it can give its number as `amount`. The finding stays new, because only the rule knows which way of its number is worse.

The note on a rule that reads files names what it reached and the module that did, a package by its name, so that its author knows where to look.

Why: a rule with many old findings could only be advisory, and an advisory rule stops nothing, so its debt grew. A list of old findings in the repository would do the same and needs upkeep at every merge; the merge base holds the old text already. The old text is read only for a pair of a rule and a file with a finding, so a change with no finding pays nothing.

What it gives up: a change may touch a file and leave its old breaches. There is no setting for the earlier behaviour. `--strict`, and a check of named files, judge every finding.

## 247. A rule about the whole project says so in the law

A rule with `scope: project` runs once in each check of the change, `--full` and `--strict`, and in no check of named files. Its `check` gets every regular file git lists below the root in `files`, and asks for a text with `read()`, as every rule asks for `tree()` and `uses()`. No type lists it. Its findings are never debt: an enforced one blocks every check until the project keeps the rule. A finding that names no file stands at the rule's line of the law, as `uses-not-read` stands at the line of its type.

Why the law and not the rule's file: a reader of the law sees what a rule judges, a change of it is named in the note, and Lawcheck knows it before it loads the module. Why `read()` and no `text`: a rule that checks whether a file is there would otherwise pay for every text of the repository.

- **An empty change runs it too.** "Every check of the change" is the promise, and a check on the main branch, where nothing differs from the base, is where a project that a merge broke would else pass in silence.
- **The change may not be to blame.** The first line counts these findings apart. The `next:` line says to make the project keep the rule, names no place of the law to edit, and comes after every error of the change itself. A note names each such rule that blocks, also when its finding is in a file of the change: the change may have touched another line of that file, and nothing compares these findings with the base. So the note says "may be older" and no more. For a program, `scope` of each finding is `project` or `file`, in the JSON of `check` and `try` and in the properties of a SARIF result, because `debt: false` alone reads as "the change brought it".
- **One file at a time.** The rule gets a list of paths and types, sent once to each runner. The tool reads one file, answers, waits until the answer has left its process, and lets the text, the tree and the uses go before the next, whatever one rule asks for at once and however many rules ask. So the run holds one text of the project at a time. What a rule keeps is in its own process, which the limit of the run does not count (decision 245), and the guard of the system's free memory watches it.
- **A long file.** One runner at a time holds a file over 1 MiB (decision 245), and only as it goes does such a rule say which files it asks for. So at its first long file the other rules about the whole project give up their runners, and run again from their start once it has ended. Looking at the size of every file first would cost each check time, and rules would then wait for a file nobody asks for. The lines and the nodes of an answer are counted before it is sent, as for a rule that judges files, and while the rule holds a long file an error on memory names it.
- **What counts as the rule's time.** Its 120 seconds stand still while its asks wait for their turn or are read, and run while an answer is on its way to it. A rule that computes without end takes no answer, so a clock that stood still until then would never stop it.
- **A limit names the rule.** No type lists such a rule, so where it reads too much, takes too long, or finds more than all the others, the `next:` line names it and never the types. Its code is the agent's to edit. Its `scope` is the user's to change, and the line says so.
- **Before the portions.** Letting a file go lets go of all that the reader holds, so these rules run before the first portion and never during one. Every rule that crashes, of both kinds, is still named.
- **No answer is kept.** Two asks for one file at once share an answer. A later ask reads the file again, because keeping it would hold every text a rule once looked at.
- **Named files.** A check of named files does not run them, and a note counts them. It calls no waiver of such a rule unused there.
- **Under `try`** a rule of the law says by its `scope` what it is about, and paths are refused for it. A file given with `--rule-file` has no entry to say it, so `--project` does. Only files with a finding have a run in the JSON, since a run for each of a hundred thousand files would say nothing.

## 248. A law from a folder, and a rule from a file

`check --law <folder>` and `try --law <folder>` judge by the `law.yaml` and `rules/` of a folder shaped as `.lawcheck` is. `try --rule-file <file>` runs a script rule that no law holds, on the types `--types` names or on paths. `--project` says that the rule is about the whole project ([decision 247](#247-a-rule-about-the-whole-project-says-so-in-the-law)). All of them go the way of `--law-from`: the rules load from a copy in `.lawcheck/.local/` that the run removes, so a rule reads no more than before (I-runner-1), and an error names the file the user gave. Settings and passes stay the repository's. Nothing is recorded, so `--law` does not go with `--review`, and a missing review is a warning.

Why: a candidate law was measured by copying it over `.lawcheck/law.yaml`, and a run stopped half-way left it there. Agents that write rules side by side each needed a clone, because `try` wanted an entry in the one law. A reviewer rule needs its `why` and its context from a law, so it is tried with `--law` and not from a file alone.

## 249. The settings name the base of the repository

`base` in `.lawcheck/config.yaml` names the branch, tag or commit a check compares with. It comes after `--base`, `LAWCHECK_BASE` and the variable of the CI service, and before `origin/HEAD`. `doctor` says which of the five gave the base. The settings of one machine do not take it, since that machine has the variable. `doctor` does not warn about `origin/HEAD`, which is right for most repositories.

What it leaves open: a change can edit the setting that chooses its own base. `docs/ci.md` therefore tells a CI job to pass `--base` or to set the variable.

## 250. A type may name the language of files whose name does not show it

`language` on a type takes one of the ids of the readers and holds for its subtypes. It counts only for a file whose name has no ending and is none a reader knows, such as `Rakefile`. Lawcheck never reads the first line of a file to guess: a law that wants to go by it writes a `content` pattern.

Why a name with no ending and not every unread file: the README and the settings beside such scripts would otherwise be parsed as code.

## 251. A brace may hold a slash

A pattern with a slash inside a brace means the patterns it writes out, so `{apps/web,packages}/**` is `apps/web/**` and `packages/**`. A `**` as a whole part of an alternative is written out the same way. It holds wherever a pattern stands. One pattern may write out 256, because a few braces in a row multiply; past that it is `law-invalid`, so matching stays linear in the path (I-glob-1). An empty alternative and a nested brace are still refused. So is a `**` that two `*` make at the edge of a brace, because nobody wrote it and it would match any depth.

## 252. `check --tap` gives every rule a result

`check --tap` judges every file and prints TAP 14: one line for each rule of the law, then one for each code Lawcheck reports itself, always the same ones. A plain `not ok` is exactly what makes the run exit 1. A rule that has only debt, or is advisory, is `not ok` with `# TODO` and the reason; a rule that judged no file is `# SKIP`. With exit 2 there is a `Bail out!` and no line for any rule. A missing review counts for its rule and fails its line exactly where `check --full` fails on it.

Why TAP and not JUnit: JUnit has no word for a rule that does not hold and does not fail the run, and none for a run with no result.

## 253. The session start holds instructions and no law

`lawcheck prime` prints how to work with Lawcheck, what is the user's to decide and what an agent may do unasked, with one count of types and rules. It names no type, path, list or rule. The agent learns what holds for a file from `lawcheck explain <path>`, which the text asks for before each file it creates or changes. What a project's own instructions say about who may change the law comes first.

The text says that a check blocks on what a change brings ([decision 246](#246-a-finding-the-change-did-not-bring-does-not-block)). The line on deleting a rule names its `scope` too.

Why: this is the owner's decision. On a law of 139 types the shortened text kept no list at all, so the largest repositories lost the boundaries first, and the whole text would take 52,102 characters. The instructions alone cost the same in every repository.

## 254. A run ends by itself and does not call process.exit

A run that has written its result ends the command's worker, sets the exit code and calls nothing more. Nothing of Lawcheck holds the process then, so Node ends it.

A run that a signal or a limit ends says so, and then does not wait for the reader to take the rest of its output. It closes standard output and standard error, and what the reader has not taken is lost, as `process.exit` would lose it. Node has no public call for this, so the run closes the handle of the stream.

What a signal makes the run say, its result as stopped or the line on standard error, waits at most 1 second for a reader. Before, a run whose caller read neither stream waited for one forever, and only SIGKILL ended it. A limit of the run still waits for the reader of standard output, because nobody has asked the run to go and the error says what to do.

The command can meet a limit before the watch of the run does: a parser is full at 2,048 MiB, and on macOS that came first. Such a run ends in the same way, so a caller that reads standard error only after the end does not hold it.

The first ending of a run is its only one. While the error of a limit or a signal waits for its reader, the command goes on, and what comes of it is dropped, a result as well as a crash. Before, a caller of `--json` that read slowly could get two documents, the second one a pass. A signal still ends a run that waits.

One case still calls `process.exit`: something else holds the process, such as a module of `NODE_OPTIONS` with a timer. The run calls it 1 second after the worker has ended.

A thread inside a call of the system that does not return, such as a read from a network drive that is gone, cannot be ended by Node, and `process.exit` waits for it as well. When the command's worker has not ended after the same second, the run puts a shell in its own place that only exits with the code, as a run that ends for its memory does. The guard then ends the runners and removes the folders. Windows has no such call, so there the run still waits for the thread.

A worker that has nothing left to wait for ends by itself, also when the event it waited for was lost. The run then ends as `internal` and names the last step. The worker starts its command without an `await` at the top of the module, since Node prints a line of the module on standard error for an await that never settles.

The second is not shorter on purpose. A run that nothing holds never reaches it, but on a busy machine the end of a killed git can take more than 100 milliseconds, and the run would then call `process.exit`, which this decision avoids. A module of the user that sends or writes something once the work is done also gets that time.

Why: decision [232](#232-a-run-ends-the-commands-worker-before-it-exits) ended the worker first, and runs of 0.1.0 still wrote their whole result and never ended. The thread that waits needs no worker. V8 compiles functions of the main thread on background threads. When such a thread needs memory while a collection runs and the heap is far past its limit, it asks the main thread to collect and waits. `process.exit` ends the background threads before it lets go of the heap, so the main thread waits for the thread that waits for it. A large result makes this likely, because its bytes count as memory of the main thread. A process that runs out of work lets go of the heap first, and that frees the thread.

A native stack shows both sides: the main thread in `WorkerThreadsTaskRunner::Shutdown` under `process.exit`, and a V8 thread in `CollectionBarrier::AwaitCollectionBackground` under `ConcurrentBaselineCompiler`. Test 1900 brings a run into that state. There the code before never ended in 10 of 69 runs, 0.1.0 in 13 of 50, and this code in none of 279, on Node 24.0.0 and 24.24.0. The fault is Node's (nodejs/node#54918, open). From 24.1.0 on, Node compiles more in the background than 24.0.0 does, so it meets the fault more easily.

The 1 second for a worker that does not end is gone. `process.exit` waits for the same worker, so the call could end nothing sooner, and it could start the wait described here.

What stays open:

- A process that something else holds can still meet the fault.
- In that second the module still runs. When it fails with an error nobody catches, Node ends the process with exit 1, also after a check that passed.
- Node drops the listeners of signals while it lets go of the heap. A signal in those milliseconds ends the process as that signal does, with no exit code of Lawcheck. The result is whole by then.

## 255. The setup skill writes the first law and nothing else

The setup skill of the plugin follows `lawcheck docs agent-setup` and ends with the first law of a repository. It writes no advice on the architecture and no target architecture. To a user who asks for either, it names the skill Drawing Board in one sentence.

It measures every draft of a law with `--law` from a folder outside the repository, and tries a rule with `--rule-file` ([decision 248](#248-a-law-from-a-folder-and-a-rule-from-a-file)). It copies nothing over the law in force, because a setup that was stopped in the middle left the draft there, and every other reader of the law took it for the law.

Its limits are advice. In a law of many types and rules, a user who wants to discuss each rule needs more than two messages of questions, and a repository can hold code that fits no type.

Why: this is the owner's decision. The plan for a large repository came to 4,551 lines, which nobody reads, and the skill writes down what the code does today, while a redesign starts from what it should do.

What it gives up: nobody proposes a boundary that no file of the repository asks for.

## 256. Stylesheets, pages, Swift and shell scripts are read, and data is not

Lawcheck reads the uses of CSS, SCSS, HTML, Swift and shell scripts with the readers of Runes 1.3.1. Swift joins the languages whose files are read for their names first ([decision 165](#165-the-reader-cache)). `language` on a type takes the ids of Runes, `bash` and `zsh` among them, and no short name such as `sh`: one spelling keeps two laws comparable.

- A page gives what its elements load. The scripts and styles written in it are not read, because a file has one view and one language today. When they name other files, `check` warns with `uses-not-read`.
- JSON, YAML and TOML get no tree and no uses, though Runes can parse them.
- An address of `new URL(…, import.meta.url)` or of a component that names a folder is dropped: it is no file, so it is neither a finding nor an unresolved use. A missing file stays unresolved.
- When no `Package.swift` places a Swift file in a module, `check` warns with `uses-not-read` for its type. Without the warning a list over an Xcode project looks kept while its files break it, and the count of unresolved uses does not tell that from a script that runs `./configure`. Runes names only the projects of Xcode, XcodeGen and Tuist, so Lawcheck looks for the `Package.swift` itself and also warns where Bazel builds the files. `doctor` prints what Runes says of the project.
- `doctor` counts grammars and not languages, since `zsh` is read with the grammar of `bash`.

Lawcheck names its own programs by their sources, as `builtFrom(new URL('../../runner/runner.ts', import.meta.url))`. The address of the built `runner.js` names no file of the repository, so the law of this repository would no longer judge that use.

## 257. The four points are written by one command, with a hash of what each checked

`tests/release/points.ts` writes `tests/release/results.json`. `run` does the two points a machine can do: the last release and the build of the checkout on each repository named by path, and two questions, one good file and one bad, to each reviewer that is set up. The two points that a person or an agent does are written down as a word, green or red. Without a word the command says what has to be repeated and why, and asks no model.

Each entry holds a hash of what it checked:

| Point | What the hash covers |
|---|---|
| `projects` | every file of `dist/` |
| `reviewers` | for each reviewer, the finished text of both questions, and the arguments of its program, or the address, the headers and the body of the request to its service |
| `setup` | the folder of the setup skill, and `docs/agent-setup.md` |
| `texts` | the pages that were read |

The job `papers` of the gate counts the hashes again. An entry whose hash differs, and an entry that is missing, is red for a version that npm does not have, and a note in a rehearsal. A result of an earlier version whose hash still holds is carried to the new version by `run`, which asks nothing again for it.

- **The reviewers that can be asked.** `claude-code` and `codex` through the program on `PATH`, with the owner's sign-in. `ollama`, `anthropic`, `openai` and `openai-compatible` through an address given in a variable; no address, key or model is written into the repository, and the command never calls a provider's own address. For `anthropic` and `openai` this holds how Lawcheck writes the question and reads the answer, and not the provider's own service. `google`, `gemini-cli` and `copilot-cli` cannot be asked, and stand-ins of the daily tests hold them. The entry is green only when all six answered both questions rightly.
- **The question is taken from the build, not from its files.** The build asks a stand-in of each reviewer, and what reaches the stand-in is hashed. So a change of one word of the question makes the entry stale, and a move of the code does not.
- **Nothing private is kept.** The file holds counts, hashes and verdicts. The repositories and their findings are printed and never written. The repository is public, so the file takes no free text, and a page is named only when git holds it.

What it gives up: the hash of `projects` covers `dist/` and not the packages Lawcheck depends on, so a new version of one of them leaves the entry fresh. The hash of `reviewers` covers what is sent and not how the answer is read. The hash of `texts` covers the pages that were named, so a page nobody named is not missed.

## 258. The setup skill leaves to a linter what the linter stops

Every rule has one guard. The setup skill writes no script for a written rule that a linter of the repository already stops. Two conditions hold:

- The linter really stops a breach. Its rule is switched on, it gives an error and no warning, and the linter runs in the project's own checks: CI, a git hook, or the script the project names for its checks. A mention in a settings file is not enough. A rule that misses one of these is treated like any other written rule.
- The user knows it and can choose otherwise. The final message names each such rule under **Not checked**, with the file that enforces it, and says that Lawcheck can hold it too. When the user asks for that, the skill writes the rule as it writes any other.

Why: a second guard of the same rule finds nothing new. Each breach shows twice, and a change of the rule has to be made in two places.

What it gives up: `lawcheck check` alone does not show a breach of such a rule. When the project later switches the linter's rule off, or takes the linter out of its checks, nothing stops the breach, and Lawcheck does not say so.

## 259. A request carries a temperature only when the user sets one

Without the setting `temperature`, Lawcheck sends none to `anthropic`, `openai`, `google` and `openai-compatible`. Only `ollama` keeps 0 as the default. A service that refuses the temperature of the user is answered with a next step that names the place of the setting.

Before, every request carried 0. What the services say of it, read on 2026-12-23:

| Service | A temperature of 0 |
|---|---|
| Anthropic | HTTP 400 on Claude 4.7 and later. The API version `2026-10-21` refuses the parameter on every model, at any value |
| OpenAI | an error on the GPT-5 and GPT-6 models with any reasoning effort but `none`; some of them have no `none` |
| Google | ignored by Gemini 3.5 and later and by Gemini 4, which may refuse it in a later generation. For Gemini 3, Google strongly recommends the default of 1 |
| `openai-compatible` | whatever the server and the model behind it do |
| Ollama | taken by every model, and advised for answers in JSON. Without it, a model runs at the value of its own file, or at 0.8 |

Not taken: a list of the models that refuse it. Each new model would make the list wrong, and `openai-compatible` can hold any model. Nor does Lawcheck send the request again without the temperature, because it would then ignore a setting of the user without a word, and spend a second call.

What it gives up: a model that takes 0 answers with more variation when the user sets nothing. The review hash covers no setting, so a recorded pass stays valid.

## 260. The MCP servers of codex are listed as the call sees them

`codex mcp list --json` also names the servers that plugins bring. The call switches the plugins off, and codex then refuses `-c mcp_servers.<name>.enabled=false` for a server that no configuration holds. So Lawcheck lists with `--disable plugins`, as it calls. Only the servers of the configuration are left, and each is switched off by name.

Tried on 2026-12-23 with a server in the configuration and one in a plugin, each of which leaves a file when it starts: with codex-cli 0.147.0, 0.171.0 and 0.180.0 neither starts, and without the switches both do. Versions up to 0.139.0 already stop at the flag `--disable view_image`.

## 261. The landing page is its own demonstration

Decision 262 replaces this one.

The top of lawcheck.dev is built from small files with a law of their own. While a visitor reads six slides, a scripted agent changes parts of the page. Then the page asks which changes the visitor saw, shows them, and lets the same agent try again under the law. Below stands a plain part with everything a reader needs, and it is open to a reader without JavaScript. `site/landing/README.md` describes the files. Krzysztof chose this design on 2026-12-24, after he had played it.

This replaces the page that VitePress built, with its animated hero, its panes of the refund rule and its copy in `index.md`. The hero stays in `film/hero/`, because the GIF of the README is made from it. So decision 237 holds for the films and no longer for the hero on the page. Decision 177 holds as it stands: the command, the check and the built folder keep their names, so no workflow changes.

- **Every output is real, and a test proves it.** `record.mjs` makes each change in a git repository of its own and writes what this checkout's `lawcheck` printed. Tests 2488 to 2490 make the changes again on each run and compare. The one output of a model cannot be made again without a call, so test 2487 holds that the page has the same sentences, facts and rule that the model read.
- **A release records again.** The page names the version that printed its outputs. The build and test 2487 are red when that is not the version of `package.json`.
- **A fact has one home.** The build takes the version, the languages, the license, the commands, the needs, the limits and the numbers of the pilot from README.md, docs/, `package.json` and `film/pilot.json`. The files in `page/facts/` are part of what the law judges, so the build cannot write them. It compares them and stops at a difference.
- **The law of the page lies in `law/`.** Lawcheck takes the nearest `.lawcheck/` upwards as the law of a folder. Under that name, an agent that works on the page would get the law of the demonstration in place of the law of this repository.
- **The page's heading speaks to the visitor.** It says what happens when an agent breaks the architecture. The opening sentence of README.md stands in the description, which search results and shared links show.

Two other stagings were drawn and dropped. In one the agent changed what the visitor had already scrolled past, which a reader can call cheating. In the other the page opened as a pull request against itself, which cannot be read on a phone.

What it gives up: the page no longer shows the refund rule, so README.md and `docs/index.md` are its only places. The story needs a browser that runs modules, and `play/play.mjs`, which plays it in Chromium and WebKit, takes about 25 minutes for each and is run by hand before a deploy.

## 262. The first screen of the landing page says what the tool does

lawcheck.dev opens with one sentence and three fields. The sentence is "Your AI agent must follow your rules.", and a crossed-out "may" stands before "must". The fields say "You write a rule.", "Your agent breaks it." and "Lawcheck stops it." The example in them is the refund rule of README.md. Below stand the files of that example, the start in five steps, the kinds of rules, where it runs, what it does not do, and questions. `site/landing/README.md` describes the files.

This replaces decision 261. A visitor had to go through six slides and a question before that page said what the tool does. Krzysztof turned it down on 2026-12-25, because a visitor has to understand the picture at first glance. The same day he picked this design from twenty sketches. Decision 177 holds as it stands: the command, the check and the built folder keep their names, so no workflow changes.

- **The crossed-out word is no text of the page.** The stylesheet writes "may", so a search engine and a screen reader get the sentence with "must" alone. `check.mjs` compares the heading.
- **The shape of the screen chooses the layout, and its width alone does not.** A tablet held upright gets three wide fields, one under another. The same tablet on its side gets three columns. Three columns on an upright tablet were narrow and mostly empty.
- **The example is the one of README.md.** The build takes the law, the rule, the code and the output from there, and test 740 runs them. Test 2497 runs the four hook commands that the page gives. Git then makes no commit, so the page may say "Commit refused".
- **The page keeps the day its words last changed.** `words.json` holds that day with a hash of the words, and the sitemap and the structured data give it. Git cannot give it, because the deploy clones only the last commit. The check fails when the words are others, and it names the command that writes the day.
- **The questions stand once.** The build makes the structured data of the questions from the text a visitor reads. A search engine drops an answer that the page does not show.
- **The styles stand in the page itself.** The first text then waits for one answer of the host. The fonts and the icons stay files.
- **The colors are the palette `poster` of `brand/tokens.json`.** The card uses it too. The documentation keeps dusk and paper.

`layout/layout.mjs` opens the built page on 26 screens in Chromium, WebKit and Firefox, and names what overlaps, is cut off, runs out of its field or leaves a field empty. It takes the place of `play/play.mjs`. Playwright stays out of this repository, so a person runs it before a deploy of a changed page.

What it gives up: Lawcheck no longer judges the page in front of the visitor, and its recorded outputs are gone. The page shows two outputs, that of README.md and that of docs/adopt-in-an-existing-repository.md, and the build takes both from there. A release has nothing to record for the page any more.

## 263. The documentation takes the look of the landing page

docs.lawcheck.dev has the ground, the headline font, the dark files and the colors of lawcheck.dev. A reader who follows a link from one to the other then sees one product. The names of the groups in the menu, the examples and the switch to dark stay.

This ends what decision 262 says of the documentation. The palette `paper` is gone from `brand/tokens.json`. The palette `dusk` stays, because the film and the icon are drawn from it.

- **A loud color marks a place and never lies under long text.** The band with the title, the page in the menu and the button to the next page are yellow. The text itself stands on the ground of the page.
- **The pages are light until a reader turns the switch, whatever the system prefers.** The landing page has no dark form. The old documentation was dark, and it wrote that into the browser of every visitor. A line in the head of each page removes that word once.
- **The title, the description and the related pages of each page are written by hand** in `site/.vitepress/pages.json`. The description used to be the first paragraph, and a search result cut it off. The build stops at a description outside 110 to 155 characters, at two pages with one title, and at a number that the page no longer says.
- **The data for a search engine says what the page shows.** `site/theme/article.mjs` compares the dates with git, and the steps and the day with the line above the title and the line below the text.
- **A block of code names its file.** `site/.vitepress/labels.ts` reads the name from the text before the block, so docs/ holds no mark that only the site would understand.
- **One script looks at the screens of both sites.** `site/theme/layout/` holds it, and each site has a `layout.mjs` that says what its pages are made of.

What it gives up: the theme of VitePress stays under the look, and `site/.vitepress/mend-theme.ts` changes seven of its files as they are read. The build stops when an update of VitePress has other lines there.

## 264. Both sites count their visits with Vercel Web Analytics

Krzysztof asked for it on 2026-12-25. `site/theme/visits.mjs` puts one script into the head of every page of lawcheck.dev and docs.lawcheck.dev, the 404 pages too. That script loads `/_vercel/insights/script.js`, which Vercel serves from the host of the page. The `lawcheck` program itself sends nothing about its use.

- **It loads only where Vercel answers:** on the two hosts and on the previews of vercel.app. Elsewhere the address has no answer, and a build on a machine would show an error in the browser.
- **The npm package `@vercel/analytics` stays out.** The documentation changes its pages without a load, and Vercel's script counts such a change by itself. The package would add an address that changes with each build, so that a blocker of ads finds it less easily.
- **The checks of both built sites run the script** on hosts that count and on hosts that do not. No built page can miss it.

What it gives up: a visitor who blocks such scripts is not counted.

## 265. chrisdudek.com serves the landing page under /toolbox/lawcheck

Krzysztof asked on 2026-12-27 for pages of his tools under `chrisdudek.com/toolbox/`. The source of this page stays in this repository, and chrisdudek.com passes it on by a rewrite. The page is built from README.md and docs/, and the tests here hold it, so it changes with a release of Lawcheck and needs no deploy of the other site. `site/landing/README.md` describes what both sides hold.

- **The build writes the page twice,** at the root and at `toolbox/lawcheck`, byte for byte. Every address in it starts with `/toolbox/lawcheck`, so the one file reads the same on both hosts.
- **`site/theme/address.mjs` names the addresses** for the build and its checks. `site/landing/public/vercel.json` is plain JSON and repeats the path, and `site/theme/visits.mjs` lists the hosts that count a visit.
- **A visit counts where the reader is.** The script of decision 264 also runs on chrisdudek.com.
- **The 404 page uses the same addresses.** A missing address below the path gets the 404 page of lawcheck.dev, and its fonts and links must work there too.

- **The address on chrisdudek.com is the canonical one,** of the page, its card and its data. The documentation names it too. `/` of lawcheck.dev redirects there, temporarily at first. Every other address of that host answers as before, except those decision 267 sends to the documentation and to the sitemap.

What it gives up: the fonts moved from `/assets/` to `/toolbox/lawcheck/assets/`. The page now needs chrisdudek.com to answer: when that site is down, `/` of lawcheck.dev leads nowhere.

## 266. The documentation is served under /toolbox/lawcheck/docs too

Krzysztof asked on 2026-12-27 for the documentation of each tool under `chrisdudek.com/toolbox/<tool>/docs`, the same for a person and for an agent. It keeps its own host and its own deploy, and chrisdudek.com passes it on as it does the page (decision 265).

- **The site is built twice into one folder.** A page of VitePress carries its base in every link and asset, so one build cannot answer at two paths. The second build doubles the time and the size of the documentation.
- **The canonical address does not change with this.** Both copies name docs.lawcheck.dev until decision 267.

## 267. The documentation lives at chrisdudek.com/toolbox/lawcheck/docs

The address of decision 266 becomes the only one. The documentation is built once, under that path, and docs.lawcheck.dev redirects every address outside it to the same page there, in one step.

- **The redirects of docs.lawcheck.dev are temporary at first,** with one line that makes them permanent. The old paths of the documentation on lawcheck.dev stay permanent, as they were. Lawcheck 0.1.0 and 0.2.0 print docs.lawcheck.dev, so these addresses redirect for good.
- **Each of the two builds publishes its own sitemap** under `/toolbox/lawcheck`, with addresses on chrisdudek.com, and chrisdudek.com names both in its robots.txt. `/sitemap.xml` of an old host redirects to the new one, and its robots.txt names no sitemap. This replaces the empty sitemap of lawcheck.dev.
- **The chapters of the tutorial are read from `/toolbox/lawcheck/film/`,** so on chrisdudek.com they are files of the same host.

## 268. The documentation deploys to Vercel alone

`.github/workflows/docs.yml` is deleted, and the documentation is no longer deployed to GitHub Pages. `.github/workflows/docs-vercel.yml` is the one workflow that builds and deploys it, to the host of decision 267. Its line `DOCS_HOST` goes with it: the address of the documentation stands in `site/theme/address.mjs`.

This replaces the paragraph of decision 210 that keeps Pages deploying and answering, and the hops it counts from `krzysztofdudek.github.io`. Where decisions 177 and 210 name `docs.yml`, read `docs-vercel.yml`. The redirect of `krzysztofdudek.github.io/Lawcheck/<path>` came from the settings of the Pages site, so it ends when Pages is switched off.

Why: docs.lawcheck.dev has been answered by Vercel, so the copy on Pages reaches no reader of that address, and Krzysztof said of the documentation on 2026-12-27: "Not on GitHub Pages."

## 269. The page and the documentation carry the bars and the footer of chrisdudek.com

Krzysztof asked on 2026-12-27 for the site and the pages of its tools to read as one site, not as parts cut off from each other, at least in the navigation. He accepted one pattern, with a dark site bar. On the landing page, on every page of the documentation and on both 404 pages stand the site bar of chrisdudek.com, under it the bar of Lawcheck, and at the very end the footer of that site.

- **The text is copied, once.** `site/theme/bars/` holds the markup and the styles as the site chrisdudek.com publishes them for its tools, and `site/theme/bars.mjs` names their version. The page, the documentation and the 404 pages are built from those files. The checks of both built sites name a page that lacks a part, and a test holds that the text does not change while its version stays.
- **The documentation keeps the bar of VitePress**, with the values of the bar of Lawcheck, because it also holds the search and the switch. The site bar and the footer stand outside the app, so they are there without scripts. From 960 px the site bar scrolls away, and the bar and the menu stay. Below it both bars scroll away, and the row with the menu stays.
- **The first screen of the landing page keeps its fit.** Its sizes count with what the two bars leave of the window, in place of `svh`.
- **The tool's own end stays** above the footer, as a `section`, because the page has one `footer`.

This ends the bar of the landing page with "Start", and the link "About Lawcheck" in the bar of the documentation. What it gives up: a change of the shared bars reaches these pages only when the files are copied again and a release or a deploy builds them. The headline of the landing page is a little smaller on a low, wide window, by what the two bars take.

## 270. A crashed script rule hides no finding of the other rules

A script rule that ends as `rule-crashed` stops only itself. The run reads the uses, the waivers and the reviews as usual, prints what the other rules found, names each crashed rule as an error and ends with exit 2. It drops everything the crashed rule found, since what it found before the crash depends on where the portions were cut. It reports no `waiver-unused` for it. It calls no reviewer, and with `--sarif` writes no file, because a file without the findings of the crashed rule would close its alerts as fixed. With `--json` the document stays `lawcheck-error/1` with an empty `findings`, and the findings of the others stand in `other_findings`, so a program that reads `findings` alone behaves as before. Any other error, a companion that crashes and `rules-too-slow` included, ends the run as before, without findings.

Why: one broken rule, also an advisory one, left a large project with no finding at all.

## 271. A node of the tree has its text, its parent and its child by field on its class

`text`, `parent` and `child(field)` are getters of one frozen class of nodes, with a setter each that sets a key of the node's own. A rule written before them keeps what it did: `Object.keys`, a spread and `JSON.stringify` of a node give the keys they gave, and a rule that sets `node.parent` itself still may. A rule about the whole project gets the text of a file with its tree. The text is a slice made at each read, so a tree holds no copy of it. Each node holds two references more, about 16 bytes. `NODE_BYTES`, the estimate of a tree a runner may hold, stays 320.

Why: 28 rules of one project searched the children for a field by hand, 18 cut the text by hand, and a plain `parent` property would have made every node a cycle that `JSON.stringify` cannot write.

## 272. A rule reads YAML with the library Lawcheck ships, and a text that is no YAML is an answer

`check` and `companion` get `readYaml(text)`, which returns `{ data, error }` and throws only for a value that is no string. The runner loads the `yaml` of Lawcheck from the folder the tool resolved and lets the runner read, since a package manager may hoist or link it out of Lawcheck's folder, and the permission model gives a runner no way to look for a package through a link. The runner loads it once, when it starts and before any rule, and takes it out of Node's cache of modules, so that what a rule leaves there, in how Node loads a module or in `process.argv` does not reach the library the next rule reads with. This keeps a rule from meeting the leftovers of another; it is no defence against a hostile rule, which shares the process with the next. A copy loaded for each rule was tried: it met a prototype a rule had given the cache, and cost each rule about 25 ms. The runner looks for a key written twice itself, in one pass, and it is an error as before: the library compares the keys of a mapping pair by pair, which takes seconds for 10,000 of them.

Why: a rule cannot load `yaml` from a project that has none, and projects matched YAML with text patterns instead. A rule reads files it did not write, so a broken one is a finding it can report, not a crash.

## 273. A check prints every error, and errors first

The text of a check held 50 findings in the order of their paths and cut the rest. With 60 warnings in early paths and 2 errors in later ones, a run exited with 1, printed no error, and its only trace of one was the `next:` line. Errors now come first in the change and in the debt, and none is ever cut. Warnings fill what is left of 50 findings, and one line counts the warnings left out. The JSON, SARIF and TAP outputs are unchanged, and so is `try`.

What it gives up: a run with hundreds of errors prints hundreds of lines.

## 274. A package of the repository that nothing declares is a use under pnpm too

pnpm links a package of the repository only into a project that declares it, so Runes reads an import of an undeclared one as a package from outside. In a repository with `pnpm-lock.yaml` no `may_use` list saw such an import, and a forbidden use passed with no unresolved use. npm and yarn link every package of the workspace, so the same repository with their lockfile failed.

Such an import now counts as a use of the member's file. It applies to an import that would otherwise be read as one from outside, in a repository that uses pnpm, and only when all of this holds:

- the name is a member of the pnpm workspace by the globs of `pnpm-workspace.yaml`, and the importing file belongs to a member too. With no `packages` listed, the root is the only member;
- the name is no built-in module of Node, which Node loads itself;
- no member that declares the name takes it from elsewhere: from the registry, as by a version range that pnpm does not link to the member or a `catalog:` entry that is one, or by `link:` or `file:` from another folder. The name then stands for that package too.

The globs name members as pnpm reads them, against the `package.json` of a folder. Which declaration links the member is Runes' answer, asked of a view where the member offers an entry of its own, so a member with only a subpath export, or with no entry at all, is read the same way. A member whose entry lies outside its folder is judged by the file the entry names.

What it gives up: the code would not run as pnpm installs it, and Lawcheck judges it as a use all the same.

## 275. `explain --uses` lists what a file uses

`lawcheck explain <file> --uses` prints each use of the file with its line, where it leads, the type and the verdict of `may_use`, also the uses Lawcheck did not resolve. A `check` shows only the forbidden ones, so an agent had no way to see what Lawcheck saw.

It is a flag of its own, and plain `explain` is unchanged, because an agent reads `explain` before every change of a file. It reads the uses as `check` does, with every file of the repository typed, so its verdicts are the ones of a check of the file. It runs no rule.

## 276. The law names the data files of its repository

`data`, a key at the top of the law, adds endings to the built-in list of documents and data files, and `.prisma` joins that list. An ending of a language that Lawcheck reads is an error of the law, with its line. The key only adds. It stands in the law and not in the settings, because it decides what Lawcheck stays silent about, and a change of it is told with the other changes of the law.

Why: a built-in list cannot know every data format, and a warning that can never be fixed in the code teaches its reader to skip warnings. Krzysztof said of the list on 2026-12-27 that it should be a list in the law and not fixed in the code.

## 277. A law written for a newer Lawcheck says so

When the number in `lawcheck:` is higher than the version that runs and the law holds a key, or a value of `status`, `scope` or `language`, that this version does not know, the errors are those unknown things alone, each saying that the law is written for that number, with the next step to update. The other problems of such a law are left out, since they can follow from the unknown ones. A newer law that can be read whole works as any other. A law that uses something newer than its number gets a note from `check` to raise it, because the message above is only true of a number that someone keeps.

Why: an older Lawcheck called a key of a newer one a misspelling, and the fix it asked for was to take out what the law meant.

## 278. A change that loosens the types of files is said

When a change edits `.lawcheck/law.yaml`, `check` types the files of the work tree by the law of the base and by the new law. For files that move from one type to another it says which rules the new type lacks and what its files may use more. A type that the old list did not name is no wider use when every file it holds now was one the old list allowed, so splitting a type says nothing. Files that no type takes any more are named with the type they had, the rules and the list that no longer hold there, since they keep less than under any type; those the change adds to `ignored` are told as a change of the law, and those of `required` that the run reports as untyped are told there. Files that had no type are left out. When the law of the base cannot be read, a note says that the run cannot tell. It is a note and never fails a check. A move of a file under an unchanged law gives no note, since the law of the base gives it the same type.

Why: a new type is the one way to loosen a law that the user was not asked about, and the list of the changes of the law names only the type that was added.

## 279. Several reviewers under names

`.lawcheck/config.yaml` may hold `reviewers`, a mapping of names to the settings of `reviewer` without `max_calls`, with `default_reviewer` and `max_calls` beside it. A reviewer rule may name one with `reviewer`; a rule that names none goes to the default. The law holds only the name, never a provider or a model.

- **One shared limit.** `max_calls` stands at the top. A limit for each name would be a second thing to add up, and the largest or the sum of several would be a number nobody can read.
- **The default is written** when there are two or more names, because the order of a file must not decide who judges.
- **A name the config does not hold** stops every command that opens the law, `check` without `--review` too; `prime` does not stop, and prints the law's summary as if the name were there. CI calls no model, and would otherwise let the mistake through.
- **One machine** may change a name in `config.local.yaml` but can add none, because the law must hold on every machine. A single local `reviewer` and the variables of 0.2.0 stand over every name, so a machine or a job whose variables name a provider and a model keeps working in a repository that moved to names. One that sets only an address, a key or a model may stop there, when the names differ in provider or address. A model given that way without a provider is refused when the names differ in provider.
- **Passes stay valid.** A line of the verdicts file does not change. The review key gets the name only when the rule writes one, so another model under a name, or another default, invalidates nothing, and after `reviewer` is written, changed or removed on a rule, only a pass recorded under the new name counts.
- **No service gets what is meant for another.** A name has its own address and key in `LAWCHECK_REVIEWER_ENDPOINT_<NAME>` and `LAWCHECK_REVIEWER_KEY_<NAME>`. The plain address serves the names without one while they call one service, and is refused when they call two. The plain key goes to the names that would get it only while they all call one service at one address; otherwise each needs its own variable.

Why: a team wants a cheap model for most rules and a stronger one for a few, and the single `reviewer` could give only one of them. What it gives up: a config with names is refused by 0.2.0, so every Lawcheck of the repository is updated before the names are written.

## 280. Antigravity CLI is a reviewer that is offered no tool, and a plugin

Gemini CLI stopped serving free accounts, Google AI Pro and Ultra on 18 June 2026; they use Antigravity CLI, the program `agy`. Lawcheck gets the reviewer `antigravity-cli` and a plugin for `agy`. A review must never change files or run commands, so the reviewer ships only with a safety gate that passed: `tests/live/antigravity.ts` runs the real `agy` against a stand-in model, with an invented key and no account.

The gate passed on `agy` 1.6.5. What holds what:

- **The agent file** (`.agents/agents/lawcheck-review.md` in the empty folder of the call, `tools: []`, no default components, no MCP, no customizations). The request offers one tool, `manage_task`, and a call that asks for a write or a command ends as an unknown tool. It loads in a new folder with no question about trust, and a missing one is refused before anything is sent.
- **The settings of the call** (`--settings`, `toolPermission: strict`, a `deny` of every read, write, command, address and MCP tool). Alone they leave the tools offered and deny each call, also over a user's settings that allow everything.
- **The empty folder** stops no write: with neither file above, `agy` writes files, in the folder and outside it, and refuses only a command. It keeps the repository's own agent files and hooks away from the call, and nothing more.
- **The tripwire.** Lawcheck reads the event stream and accepts three step types, `user_input`, `agent_response` and `error_message`; any other step, and any step that names a tool, ends the program and refuses the answer. An event other than `init`, `step_update` and `result`, and a line that is no event, refuse the answer too: a signed-in account and a signed-out one printed neither. The list is of what may pass because `agy` 1.6.5 reports a call of `finish` as the step type `finish` and one of `ask_question` as `unknown`, both with no tool name, which a list of what may not pass let through. It comes after the step was reported, so it refuses an answer and undoes nothing; the two locks above are what stop the change.

The reviewer refuses an `agy` older than 1.6.5, the version the gate ran on: on 1.2.16 an agent with `tools: []` still tried a command (antigravity-cli issue 1015). Two effects stay, and the page names them: each review is saved in the user's list of conversations, and the user's own MCP servers start with it. `init.tools` lists every tool whatever the agent has, so Lawcheck does not read it; the gate calls each of those names and each must be refused. The version is read only from a line of `agy --version` that holds a version and nothing else, so a notice beside it cannot stand for it. `doctor` does not ask `agy` whether it is signed in.

The plugin is the folder of the other plugins with `.antigravity-plugin/plugin.json` and `hooks.json` at its root, which Claude Code, Codex and Copilot CLI do not read (each was run with the file there and got the text of `prime` once). `agy` starts the hook in the plugin's folder, so the hook takes `cwd`, else the first of `workspacePaths`, and says nothing without both.

Tried on 29 December 2026 on Linux with a signed-in account and its default model: 19 of 20 verdicts as expected (the twentieth failed a multiplication by a quantity nothing held to a whole number), one call took 4 to 11 seconds, a review reported only `user_input` and `agent_response`, also with the plugin installed, the session start arrived as a `system_message` step, and `/setup` in print mode wrote a law that passed, with `--dangerously-skip-permissions`, after allow rules could not cover its shell commands. So the README, the documentation's first page and the landing page name Antigravity CLI. Not tried: an interactive session, an install from the repository's address, macOS and Windows. Entering Google's list of plugins is left for later.

## 281. `lawcheck guard` makes a hook or a CI job run the check

A law that nothing runs stays unchecked: a hook or a job is the only way it is checked without somebody thinking of it, and an agent asked to write one copied it from the pages by hand. One command now writes it: `lawcheck guard commit`, `push`, or `ci --law own|base|both`, and `lawcheck guard` alone says what runs the check.

- **It never changes a file that is there.** It writes a file only where none is. husky, lefthook, pre-commit, a hooks folder of the user or the machine, a hook that is there: it writes nothing, exits 2 with `hook-in-the-way` and prints the lines to add.
- **A hook judges the branch, not the commit**: everything since the base, as the files lie on disk. The base is the one the settings or `origin/HEAD` give when the command runs, else `origin/` and the current branch. Before a commit, a repository without it judges against its last commit, and one with no commit judges every file.
- **Guarded is said of known shapes only.** A hook or a job runs the check when it is what `lawcheck guard` writes or prints, now or as the pages show it, or a hook file of nothing but plain lines, one of them the check. A CI job counts with the triggers and keys of the known job. Any other file that names `lawcheck` is `not known`, and `guard` and `doctor` show its line: Lawcheck sees it and cannot tell whether it holds, so the user looks. A file that does not name it is `off`. A reader of shell and YAML in general was built and reviewed twice, and each review found new ways past it: a here-document, a `trap`, a job that starts by hand. The price is that a working setup of one's own, such as an npm script or a check inside a condition, is `not known` too.
- **Each job stops by itself** at the first check that fails, since some runners go on to the next line.
- **A missing Lawcheck fails the hook.** The hook has no "skip if absent" line, and never passes `--review`, so it never pays for a model.
- **`--law` has no default.** Which law judges a pull request stays the team's choice ([decision 226](#226-the-law-that-judges-a-change-in-ci-is-the-teams-choice)).
- **Only GitHub gets a file**, since its jobs are files of their own. GitLab and Azure keep every job in one file, so Lawcheck prints the job.
- **A hook does not come with a clone.** `guard commit` in the clone switches the committed hook on, `doctor` notes when it is off, and a CI job needs no setting.
- **`doctor` gives a note and never a failure**, since a repository may be guarded by something Lawcheck cannot see.

Why: the owner asked for setup to offer the guard, because it is the only way the law is checked. What it gives up: a repository with a hook tool gets lines to paste, not a change.

## 282. Setup writes a small law where there is no code, and every setup asks who runs the check

The setup measures the code that is there, so with none it had nothing to measure and nothing to ask. A law written far ahead of the code is mostly empty types and rules that guess wrong, while the boundaries between parts hold.

- **Where git lists no code**, the agent asks one message of four questions and writes one type for each part the user names, about five at most, with `required` over the source folder and a `may_use` list on each. It writes no script rule and no reviewer rule unless asked, and no ready shape of layers. The law is proved like any other, outside the repository.
- **It is a page of its own**, `docs/new-project.md`, which the setup page sends to, because the setup page stands at the most `lawcheck docs` prints.
- **Every setup ends with one question, who runs the check**, and runs `lawcheck guard` only on a yes. "I don't mind" is no yes, since `guard` writes outside `.lawcheck/`. The page recommends the hook before each commit and both laws in CI, and the choice of the law stays the user's ([decision 226](#226-the-law-that-judges-a-change-in-ci-is-the-teams-choice)).

This changes [decision 255](#255-the-setup-skill-writes-the-first-law-and-nothing-else) and [decision 258](#258-the-setup-skill-leaves-to-a-linter-what-the-linter-stops) in one way: the setup still writes only the law by itself, and outside `.lawcheck/` it changes only what `lawcheck guard` writes after the user's yes.

Why: the owner asked for setup to work in a new project, and to offer the guard, because a law that nothing runs is not checked. What it gives up: every setup asks one question more.

## 283. Lawcheck reads with Runes 1.3.2, and a broken parser is not a full one

Lawcheck pins Runes 1.3.2. Two answers of the readers change: a Swift constant, function or member written with a capital letter is no longer unresolved in the file that declares it, and a comment line of a shell script with a parse error is no longer read as a command.

Runes now gives the code of an abort, `ERUNTIMEABORTED`, also to a parser that trapped and was left damaged without running out of memory, as some 2,100 comment lines after an unfinished expression in a PHP file leave it. Such a parser reads no file after that. The cause of the error tells the two apart. An abort stays `memory-too-large`. A trap is `parser-failed`, which ends the run with exit 2, names the file the run was reading, and says that a file read before it can be the cause, since a parser can be left close to broken and fail on a harmless file.

Why: Lawcheck would have said that the parser reached its 2048 MiB, which is false, and would have asked the user to leave out a file that may not be at fault.

What it gives up: nothing, since the run ended on such a file before too.

## 284. A release renders and attaches no film

A release has no step for the hero, the loop or the chapters: nothing is rendered or attached to the GitHub release, and `film/publish.mjs` is not run. This ends what decision 237 says of the hero's GIF at the top of the README, and what decision 261 says of where that GIF comes from. The tools of `film/`, their tests and `film/published.json`, which lists nothing, stay.

Why: README.md opens with the picture of the three fields, and test 1426 holds it there, so `publish.mjs` would put an image where the test refuses one. The landing page and the documentation show no film. The written steps asked for work that nobody would see.

What it gives up: the hero and the edit of the films keep the words of before the picture, so a film that comes back is rewritten first.
