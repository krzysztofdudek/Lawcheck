# Settings

A [reviewer rule](concepts.md#reviewer-rule) needs a model to judge it. Lawcheck reads the API key of that model's service from an environment variable alone, so no API key goes into a committed file. The other settings live in `.lawcheck/config.yaml`, beside the law. You may leave the file out. Without it, every setting has its default, and Lawcheck has no reviewer. One machine can set its own reviewer without a commit ([On one machine](#on-one-machine)). [Script rules](concepts.md#script-rule) need no settings.

```yaml
reviewer:
  provider: openai-compatible
  model: your-model-id
```

| Key | Value | Default |
|---|---|---|
| `reviewer` | a mapping of the keys below | none: no reviewer |
| `reviewers` | a mapping of names to reviewers, in place of `reviewer` ([Several reviewers](#several-reviewers)) | none |
| `default_reviewer` | with `reviewers`: the name that judges a rule that names none | the only name |
| `max_calls` | with `reviewers`: the most requests one run sends to all of them | 100 |
| `runner` | `global`, `npx`, `pnpm`, `yarn` or `bun` | `global` |
| `base` | a branch, a tag or a commit: the [base](concepts.md#base) of a check | none |
| `memory` | a whole number of MiB, at least 512: the memory a run may hold | 1536 |

An empty file, or a file that holds only comments, sets nothing.

## base

Write it as one line, such as `base: origin/develop`, in a repository whose changes go into another branch than the one `origin/HEAD` names. Lawcheck takes the base from it when `--base`, `LAWCHECK_BASE` and the CI service give none (`lawcheck docs change`). With `--law-from`, Lawcheck reads it from the file of that commit, as it reads every setting. Lawcheck does not read it from `config.local.yaml`. On one machine, set `LAWCHECK_BASE`. In CI, pass `--base` or set the variable, because a change can edit this setting ([CI and git hooks](ci.md#_5-give-the-base-on-another-ci-service)). On the base's own branch, a check against it finds nothing changed and passes. An empty text, and a text that starts with `-`, are `config-invalid`. Write a name of digits alone in quotes, such as `base: "2024"`.

## reviewer

The five providers that call a model over HTTP are `anthropic`, `openai`, `google`, `openai-compatible` and `ollama`. The other five are programs that Lawcheck starts: `claude-code`, `codex`, `gemini-cli`, `copilot-cli` and `antigravity-cli`.

| Key | Value | Default |
|---|---|---|
| `provider` | `anthropic`, `openai`, `google`, `openai-compatible`, `ollama`, `claude-code`, `codex`, `gemini-cli`, `copilot-cli` or `antigravity-cli` (`lawcheck docs providers`) | none: no reviewer |
| `model` | a non-empty string of at most 256 characters with no control character | required for the five HTTP providers; without it the five programs run their own default |
| `timeout` | an integer of seconds, from 1 to 86400, for one call | 60; 300 for `ollama` and the five programs |
| `temperature` | a number, at least 0 | none is sent, so the model runs at its own; 0 for `ollama`; the five programs take none |
| `max_chars` | an integer, at least 1: the largest prompt sent, in characters | 50000 |
| `parallel` | an integer, at least 1: requests in flight at once | 4; 1 for the five programs |
| `max_calls` | an integer, at least 0: the most requests one run sends, a request sent again included | 100 |

This file sets every key:

```yaml
reviewer:
  provider: ollama
  model: your-model-id
  timeout: 120
  temperature: 0
  max_chars: 80000
  parallel: 2
  max_calls: 40
```

Many models of `anthropic` and `openai` refuse a `temperature` other than 1. When the service refuses the one you set, Lawcheck stops with [`reviewer-unreachable`](codes.md#reviewer-unreachable), and the `next:` line names the setting to take out. Without the setting, a model that takes a lower temperature varies its answers more than at 0.

This file sets `claude-code` with a model and a longer timeout:

```yaml
reviewer:
  provider: claude-code
  model: your-model-id
  timeout: 600
```

## Several reviewers

`reviewers` gives several reviewers, each under a name, for a repository whose rules need different models. A [reviewer rule](reviewer-rules.md#a-rule-with-its-own-reviewer) names one in the law. A rule that names none goes to `default_reviewer`.

```yaml
reviewers:
  quick:
    provider: ollama
    model: your-local-model
  careful:
    provider: claude-code
    model: your-model-id

default_reviewer: quick
max_calls: 100
```

A name is written like a rule id, such as `quick` or `long-context`. Each name takes the keys of `reviewer` except `max_calls`. With one name, `default_reviewer` may be left out. With two or more it is required. `max_calls` at the top is one limit for the whole run, shared by all names.

`reviewer` and `reviewers` in one file are `config-invalid`. So are `default_reviewer` and a `max_calls` at the top without `reviewers`, and a name with no provider. A rule that names a reviewer the config does not have stops `lawcheck check` with `law-invalid`, also without `--review`.

`check --review` prints one line for each reviewer it asks, and asks them one after another, in the order of the config:

```text
lawcheck: 12 reviewer calls to ollama (quick)
lawcheck: 3 reviewer calls to claude-code (careful)
```

`doctor --reviewer` sends one test request to each name that a reviewer rule uses, and its `reviewer` check names each of them.

A pass is held with the name its rule had, or with none. Changing the model or the provider under a name, or the default, keeps every pass. After you write, change or remove `reviewer` on a rule, `check --review` asks again for each of its files that has no pass under the new name, also when that name is the default's. A rule put back as it was counts its earlier passes again, as long as `.lawcheck/verdicts` holds them.

Lawcheck 0.2.0 does not read `reviewers` and stops with `config-invalid`. Update Lawcheck on every machine and in CI before you write names.

### Names on one machine

One machine either has one reviewer for everything, or changes a name:

| Where | What it does with `reviewers` |
|---|---|
| `reviewers.<name>` in `.lawcheck/config.local.yaml` | changes that name, key by key; a `provider` there takes no `model` and no `temperature` from below |
| `max_calls` in `.lawcheck/config.local.yaml` | changes the shared limit |
| `reviewer` in `.lawcheck/config.local.yaml`, or a variable such as `LAWCHECK_REVIEWER_PROVIDER` | stands over every name |

A machine or a CI job whose variables name a provider and a model therefore keeps working after a repository moves to names. One that sets only an address, a key or a model may stop when the names differ in provider or address ([Addresses and keys by name](#addresses-and-keys-by-name)). `LAWCHECK_REVIEWER_MAX_CALLS`, or `reviewer.max_calls` of the local file, is the shared limit. A `model` given this way without a `provider` is `config-invalid` when the names differ in provider. `config.local.yaml` can add no name and cannot set `default_reviewer`, because the law must hold on every machine.

### Addresses and keys by name

Two variables take a name at the end, in capitals with `_` for `-`: `LAWCHECK_REVIEWER_ENDPOINT_<NAME>` and `LAWCHECK_REVIEWER_KEY_<NAME>`, such as `LAWCHECK_REVIEWER_KEY_LONG_CONTEXT`. For that name they stand over the plain ones.

- The plain `LAWCHECK_REVIEWER_ENDPOINT` serves the names without one of their own. When those names use more than one HTTP provider, it is `config-invalid`, because one address cannot serve two services.
- The plain `LAWCHECK_REVIEWER_KEY` goes to the names that would send it only while they all call one service at one address. `ollama`, a program, a name with a key of its own and a name that sends its provider's own variable would not send it, so they do not count. When the others differ, none of them gets it, and each needs its `LAWCHECK_REVIEWER_KEY_<NAME>` or the provider's own variable.

Lawcheck hides every such key in its output and passes none of these variables to a program.

## memory

A run that needs more memory than it may hold stops with [`memory-too-large`](codes.md#memory-too-large) and exit 2. Raise the limit when a file needs more, such as 12 MB of generated Java:

```yaml
memory: 3072
```

One file serves machines of different size, so a machine with less memory takes what it has. A run never holds more than 85 percent of the machine's memory. With less than 1,792 MiB in the machine, it holds at most all but 256 MiB, and with less than 512 MiB at most half. In a container, the container's limit counts as the machine's memory. The `config` line of `lawcheck doctor` prints the limit in force and what sets it:

| The line ends with | What sets the limit |
|---|---|
| `memory 1536 MiB (the default)` | nothing |
| `memory 3072 MiB (.lawcheck/config.yaml)` | the setting |
| `memory 13926 MiB (.lawcheck/config.yaml asks for 16384, and this machine has 16384 MiB)` | the setting, cut to what the machine allows |
| `memory 768 MiB (this machine has 1024 MiB)` | the machine, with no setting |

The limit counts Lawcheck's own process. It does not cover the programs that run your script rules. The parser has a limit of its own, 2,048 MiB, which no setting moves, so a file such as 24 MB of data written as code fits under no `memory`. Lawcheck does not read `memory` from `config.local.yaml`, and no variable sets it.

## Keys and values Lawcheck refuses

Lawcheck stops with `config-invalid` and exits with code 2 in these cases:

- a key outside the table;
- a key written twice;
- a value outside the table.

The error names the line. When a known key or provider differs by one or two letters from what you wrote, the message names it. Three cases get a message of their own.

The first case is an API key written into the file. An API key never goes into a committed file, so Lawcheck reads it from an environment variable instead (section "Variables" below):

```text
reviewer:
  provider: openai-compatible
  model: your-model-id
  keys: sk-...
```

The second case is the address of the endpoint. Lawcheck takes it from `LAWCHECK_REVIEWER_ENDPOINT`:

```text
reviewer:
  endpoint: https://example.com/v1
```

The third case is a temperature for one of the five programs. Each program runs at its own temperature:

```text
reviewer:
  provider: codex
  temperature: 0
```

When `.lawcheck/config.yaml` or `.lawcheck/law.yaml` is a symbolic link, Lawcheck reads the file it leads to. An error about such a file shows none of its text, because the link can lead to a secret outside the repository.

## runner

The `runner` setting names the command that starts Lawcheck in this repository. With a value other than `global`, `lawcheck prime` names that command to the coding agent. The Claude Code plugin starts Lawcheck with it:

| `runner` | The command | Its install hint |
|---|---|---|
| `global` | `lawcheck` | `npm i -g lawcheck` |
| `npx` | `npx --no-install lawcheck` | `npm install` |
| `pnpm` | `pnpm exec lawcheck` | `pnpm install` |
| `yarn` | `yarn run lawcheck` | `yarn install` |
| `bun` | `bun x --no-install lawcheck` | `bun install` |

```yaml
runner: pnpm  # pinned in package.json
```

With `global`, the plugin runs the `lawcheck` program on your `PATH`. With any other value, the package manager takes the `lawcheck` program from the repository's own files. The repository then decides which code runs on your machine, with your rights, each time the plugin starts Lawcheck. Use the plugin in such a repository only when you would run its code yourself.

`lawcheck doctor` fails its `config` check when the program of the `runner` setting, such as `pnpm`, is not on the `PATH`.

The plugin reads the `runner` setting without a YAML parser. It takes the first line that starts with `runner:` in its first column. The value is the rest of that line, trimmed. A comment after a space or a tab is not part of the value. With no such line, the setting is `global`. Lawcheck stops with `config-invalid` on a value outside the five of the table. It stops the same way when YAML reads a value other than the one the plugin took, as with `runner: "pnpm"` or a key in flow style. Write `runner: pnpm` on a line of its own, at the top level.

Yarn 1 prints lines of its own around the output of `yarn run`. To read the JSON of `--json`, start Lawcheck with `yarn --silent run lawcheck`. The flag `--silent` leaves those lines out.

Yarn 4.15.0 and later hold back a package published less than a day ago. Lawcheck reads the code of each language with the package `@chrisdudek/runes`. These pages call that package Runes. On the first day after a release of Lawcheck or of Runes, `yarn add` ends with `YN0016` and `quarantined`. With this line in `.yarnrc.yml`, Yarn installs both packages on that first day. Yarn 4.10.1 to 4.14.1 hold nothing back and accept the line. Yarn 4.0.0 to 4.9.4 do not know the line and stop every command with `Usage Error`. Leave the line out for those versions.

```text
npmPreapprovedPackages: [lawcheck, "@chrisdudek/runes"]
```

pnpm 11 and later also hold back a package published less than a day ago. They do not stop `pnpm add`: `pnpm add --save-dev lawcheck` installs the newest version that is at least a day old. On the first day after a release, you therefore get the release before it. pnpm holds Runes back in the same way. `pnpm install --frozen-lockfile`, as CI often runs it, does stop on that day when the lockfile holds the new release. With this line in `pnpm-workspace.yaml`, pnpm installs both new versions on that first day:

```text
minimumReleaseAgeExclude: [lawcheck, "@chrisdudek/runes"]
```

## On one machine

Two places set the reviewer on one machine, without a commit: the file `.lawcheck/config.local.yaml` and environment variables. Both take every key of the `reviewer` section.

`.lawcheck/config.local.yaml` has the shape of `.lawcheck/config.yaml` and holds only the keys you change:

```yaml
reviewer:
  provider: copilot-cli
  model: local-model
  max_calls: 7
```

The file takes the `reviewer` section alone. A `runner` there is `config-invalid`, because the plugin reads `runner` from `.lawcheck/config.yaml`. Git ignores the file, because `.lawcheck/.gitignore` names it. A `.lawcheck/` folder that `lawcheck init` did not make may have no such line: add the line `config.local.yaml` to `.lawcheck/.gitignore` there. When git tracks the file, Lawcheck stops with `config-invalid`.

Each key has a variable:

| Variable | Key |
|---|---|
| `LAWCHECK_REVIEWER_PROVIDER` | `provider` |
| `LAWCHECK_REVIEWER_MODEL` | `model` |
| `LAWCHECK_REVIEWER_TIMEOUT` | `timeout` |
| `LAWCHECK_REVIEWER_TEMPERATURE` | `temperature` |
| `LAWCHECK_REVIEWER_MAX_CHARS` | `max_chars` |
| `LAWCHECK_REVIEWER_PARALLEL` | `parallel` |
| `LAWCHECK_REVIEWER_MAX_CALLS` | `max_calls` |

For each key, Lawcheck takes the first place that sets it: the variable, then `.lawcheck/config.local.yaml`, then `.lawcheck/config.yaml`, then the default. An empty variable counts as not set. A wrong value in either place is `config-invalid`, and the error names the file and its line, or the variable.

A model and a temperature are written for one provider. A place that sets `provider` therefore takes no `model` and no `temperature` from a place below it. With `provider: copilot-cli` in `.lawcheck/config.local.yaml` and no `model` there, `copilot` runs its own default model, whatever model `.lawcheck/config.yaml` names.

An API key goes in neither file. It stays in an environment variable ([Variables](#variables)).

`lawcheck doctor` names the reviewer in force in its `config` line. When a variable or `.lawcheck/config.local.yaml` sets a value, the line gives the place of the provider, of the model and of each other value set there:

```text
ok  config  reviewer copilot-cli (.lawcheck/config.local.yaml), model env-model (LAWCHECK_REVIEWER_MODEL), timeout 90 (LAWCHECK_REVIEWER_TIMEOUT), max_calls 7 (.lawcheck/config.local.yaml); memory 1536 MiB (the default)
```

`lawcheck explain --rule <id>` prints the same text in the line `judged by:` of a reviewer rule.

A pass in `.lawcheck/verdicts` names no provider and no model. A pass that your reviewer records therefore counts on every machine and in CI, as a pass of the committed reviewer does. Lawcheck also keeps an answer when the reviewer changes: `check --review` asks the new reviewer only about content with no answer yet, and `check --review --again` asks it about everything. A law with `signers` decides whose passes count ([Signed passes](reviewer-rules.md#signed-passes)).

Under `--law-from`, Lawcheck takes `.lawcheck/config.yaml` from the commit. The variables and `.lawcheck/config.local.yaml` of the machine still stand over it.

## Variables

| Variable | What Lawcheck does with it |
|---|---|
| `LAWCHECK_BASE` | takes it as the base of the change when `--base` is not given (`lawcheck docs change`) |
| `GITHUB_BASE_REF`, `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, `CI_COMMIT_BEFORE_SHA`, `SYSTEM_PULLREQUEST_TARGETBRANCH` | take the one that the CI service sets as the base of the change, when neither `--base` nor `LAWCHECK_BASE` is given (`lawcheck docs ci`) |
| the seven variables of [On one machine](#on-one-machine), such as `LAWCHECK_REVIEWER_PROVIDER` | takes each as the value of its key of the `reviewer` section, over both config files |
| `LAWCHECK_REVIEWER_ENDPOINT` | sends the requests of the HTTP providers to this address, which `openai-compatible` needs: `http:` or `https:`, with no user, password, query or fragment |
| `LAWCHECK_REVIEWER_KEY` | sends it as the key of `openai-compatible`, and of `anthropic`, `openai` and `google` when their own variable is unset or `LAWCHECK_REVIEWER_ENDPOINT` is set |
| `LAWCHECK_REVIEWER_ENDPOINT_<NAME>`, `LAWCHECK_REVIEWER_KEY_<NAME>` | the address and the key of one reviewer of `reviewers` ([Addresses and keys by name](#addresses-and-keys-by-name)) |
| `LAWCHECK_SIGNING_KEY` | signs each pass that `check --review` records, when the law names signers ([Signed passes](reviewer-rules.md#signed-passes)); Lawcheck hides it as a key and passes it to no program |
| `ANTHROPIC_API_KEY` | sends it as the key of `anthropic`, and passes it to `claude` |
| `OPENAI_API_KEY` | sends it as the key of `openai`, and passes it to `codex` |
| `GOOGLE_API_KEY` | sends it as the key of `google`, and passes it to `gemini` |
| `ANTHROPIC_AUTH_TOKEN` | passes it to `claude` |
| `CLAUDE_CODE_OAUTH_TOKEN` | passes it to `claude` |
| `CODEX_API_KEY` | passes it to `codex` |
| `GEMINI_API_KEY` | passes it to `gemini` and to `agy` |
| `COPILOT_GITHUB_TOKEN` | passes it to `copilot` |
| `GH_TOKEN` | passes it to `copilot` |
| `GITHUB_TOKEN` | passes it to `copilot` |
| `COPILOT_PROVIDER_API_KEY` | passes it to `copilot` |
| `COPILOT_PROVIDER_API_KEY_COMMAND` | passes it to `copilot`; it holds a command, so Lawcheck does not hide its value as a key |
| `COPILOT_PROVIDER_BEARER_TOKEN` | passes it to `copilot` |
| `CI` | treats the run as a CI job, where a [check of the change](concepts.md#check-of-the-change) with no base is `base-unreachable`; set to an empty value, 0, false, no or off, in any letter case, it means no job. Without `CI`, a CI service's own variable, such as `GITHUB_ACTIONS`, marks the job |
| `PATH` | finds `git` and the reviewer programs there, and leaves out relative and empty entries |
| `NODE_OPTIONS` | refuses every command when it holds `--permission`, under which Lawcheck cannot read its own files |
| `TMPDIR` | makes the folder of a reviewer program there; `TEMP` on Windows |

Lawcheck counts an empty variable as unset. Each reviewer program gets the sign-in variables of its own rows in the table, and none of the other rows. Lawcheck passes `LAWCHECK_REVIEWER_KEY`, `LAWCHECK_REVIEWER_ENDPOINT` and the ones with a name to no program.

## Limits

| What | Value | Code |
|---|---|---|
| One file | 536,870,888 bytes, the longest text Node can hold | `file-too-large` |
| The text a changed file had at the base | 16 MiB | none; [its findings count as new](change.md#when-the-old-text-cannot-be-compared) |
| The law | 1 MiB, 10,000 rules and 1,000 types | `file-too-large` |
| The settings | 1 MiB | `file-too-large` |
| The findings of one run | 200,000, with 16 MiB of messages | `too-many-findings` |
| One message of a script rule | 4,096 characters | `rule-crashed` |
| A script rule's load, and each call | 30 seconds; 120 seconds for the call of a [rule about the whole project](law.md#scope) | `rule-crashed` |
| All script rules of a run | 600 seconds | `rules-too-slow` |
| One step of a run, such as reading one file | 30 seconds | `step-too-slow` |
| The memory of a run | `memory`, or 1,536 MiB; less on a small machine ([memory](#memory)) | `memory-too-large` |
| The memory the system has left | 128 MiB | `memory-too-large` |
| A reviewer prompt | `max_chars` of its reviewer | `too-large-to-review` |
| The reviewer requests of one run | `reviewer.max_calls`, or `max_calls` with `reviewers`, or `--max-calls <n>` for one run | `too-many-reviews` |
| A reviewer's reply | 4 MiB | `reviewer-unreachable` |
| The findings `check` prints as text | every error, and warnings up to 50 findings in all; `--json` lists all | none |
| The findings `try` prints as text | 50; `--json` lists all | none |

Next: [Script rules](script-rules.md)
