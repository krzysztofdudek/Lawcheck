# Upgrade Lawcheck

This page takes a repository from 0.1.0 to 0.2.0. Lawcheck 0.2.0 reads the law, the settings and the recorded passes of 0.1.0 as they are, so the upgrade needs no new review. Three things change without a setting:

- Lawcheck reads stylesheets, pages, Swift and shell scripts, so a `may_use` list can now forbid a use in them;
- the gate gets softer: an old finding in a file you edit no longer fails the check;
- the plugin of your coding agent, once you update it, checks no file.

The first three steps prepare for the last two changes, and for the few rules and scripts that need an edit. Do them before you install. Step 6 shows what the first change finds. If you run an alpha version, start with [From an alpha version](#from-an-alpha-version).

The outputs below come from a repository whose `main` holds the law and the enforced rule `no-console` of [Bring a law into an existing repository](adopt-in-an-existing-repository.md). On `main`, line 2 of `src/core/report.ts` calls `console.log`, and line 2 of `src/core/tax.ts` calls `console.warn`.

## 1. Decide how strict the gate stays

On a branch, you add a line at the end of `src/core/report.ts`:

```ts
export function report(total: number): void {
  console.log('total', total);
}

export const unit = 'EUR';
```

0.1.0 fails this change on the old call in line 2. 0.2.0 counts that call as [debt](concepts.md#debt) and passes:

```text
$ lawcheck check --base main
```

```output
lawcheck: PASS  1 changed file (against main), 1 finding in debt
```

A second call of `console.log` in this file would still fail the check ([Old findings and new ones](change.md#old-findings-and-new-ones)). If that suits you, there is nothing to do in this step.

A team that made people clean each file they touch loses that push. No setting brings it back. Two commands stay strict, and you can add one to your CI job or hook:

- `lawcheck check --strict` fails on every old finding of the repository that would fail a change if it were new. Use it once the debt is paid.
- `lawcheck check` with the changed files named fails on every error in them, as the plain check of 0.1.0 did:

```text
$ lawcheck check src/core/report.ts
```

```output
lawcheck: FAIL  1 error in 1 named file

src/core/report.ts:2  error[no-console]  writes to the terminal with console.log
  why:  Only the command layer writes to the terminal.

next: fix src/core/report.ts:2
```

Run the second one beside the plain check. For named files, a missing review is only a warning.

A rule that reads files itself, such as one that imports `node:fs`, still fails on old findings. A note names it ([When the old text cannot be compared](change.md#when-the-old-text-cannot-be-compared)).

## 2. Set up a gate outside the plugin

The plugin of 0.1.0 ran `lawcheck check` after an edit and before the agent finished. The plugin of 0.2.0 only tells the agent how to work with the law when a session starts. If no git hook and no CI job runs `lawcheck check`, nothing checks the code after the update, unless you or the agent run the command.

Set up a [git hook](ci.md#git-hooks) or a [CI job](ci.md#a-ci-job) first. A repository that has one needs nothing here.

## 3. Look through your rules and scripts

A law of 0.1.0 and its rules seldom need an edit. Look for these:

| In your repository | What 0.2.0 does | What to do |
|---|---|---|
| a rule whose id is `file-changed` | stops with [`law-invalid`](codes.md#law-invalid), because the id is now a code of Lawcheck | give the rule and its file another name |
| a script rule whose findings have a field `amount` that is no finite number | stops with [`rule-crashed`](codes.md#rule-crashed) | give the field another name, or leave it out |
| a script rule that collects something over several files | judges more than 8 MiB of code in portions, and what the rule keeps in a variable can be gone in the next portion | see [Calls](script-rules.md#calls) |
| a code file over 512 KiB, such as generated code | reads its uses and its syntax tree, which 0.1.0 left out. A very large file can stop the run with [`memory-too-large`](codes.md#memory-too-large) or [`step-too-slow`](codes.md#step-too-slow) | leave a file you do not want checked out of the types with a pattern that starts with `!` |
| a type with a `may_use` list that holds stylesheets, pages, Swift files or shell scripts | judges their uses, which 0.1.0 only warned about with [`uses-not-read`](codes.md#uses-not-read). A use that stood at the base is debt | run step 6, then change the code, or add the type to the list |
| a `new URL('./worker.js', import.meta.url)` that stands for `worker.ts` | counts the use as unresolved and no longer judges it ([Languages and uses](languages.md#the-languages-whose-uses-are-read)) | name the source file if the use has to stay judged |
| a script rule that handles `absent: 'too-large'` | never gives that answer | nothing, or delete those lines |
| a script that looks for the code `text-too-large` | has no such code | look for `memory-too-large` |
| a container with less than 1,792 MiB of memory | lets a run hold less than 0.1.0 did | give the container more memory if a check stops with `memory-too-large` |
| a script that counts the items of `findings` in `check --json` or in the SARIF file | also lists the old findings of the changed files | read `summary.errors`, or count by `findings.blocking`; in SARIF, count the results whose `runs.results.level` is `error` |
| a script that tells exit 2 by a missing `findings` | prints an empty `findings` and `"result": "error"` | read `result` first |
| the script for GitHub annotations of `lawcheck docs ci-findings` | shows no errors of a run that ends with exit 2 | copy the script again ([Findings in the pull request](ci-findings.md)) |
| a script that reads `summary.debt` | leaves the files not read for uses out of that number, and counts no document and no data file | read `summary.not_read` for the files not read |
| a script that reads the `types` or the `config` line of `lawcheck doctor` | counts the code files apart from the others, and ends `config` with the memory a run may hold | change what the script looks for |
| a script that looks for `debt (outside this change)` | prints `debt (not from this change)` | look for the new words |
| a program that reads `step` in `prime --json` | prints no `step` | stop reading it |
| a build or an editor that writes files during the check | stops with [`file-changed`](codes.md#file-changed) and exit 2 | run the check once nothing writes |
| the plugin settings `check_after_edit` and `check_before_stop`, or their variables `LAWCHECK_PLUGIN_CHECK_AFTER_EDIT` and `LAWCHECK_PLUGIN_CHECK_BEFORE_STOP` | reads none of them | delete them |

The [Changelog](changelog.md) lists every change.

## 4. Install 0.2.0

Run the install line with `@latest`:

| Installed | Upgrade with |
|---|---|
| globally | `npm install --global lawcheck@latest` |
| with npm | `npm install --save-dev lawcheck@latest` |
| with pnpm | `pnpm add --save-dev lawcheck@latest` |
| with Yarn | `yarn add --dev lawcheck@latest` |
| with Bun | `bun add --dev lawcheck@latest` |

Without `@latest`, npm and pnpm keep to the range in `package.json`. The range `^0.1.0` leaves out 0.2.0, so 0.1.0 stays.

In a project, commit `package.json` and the lockfile. The CI job, the hooks and each machine then run the same version.

`lawcheck --version` prints the version that runs. In a project, start Lawcheck through the package manager, as in `pnpm exec lawcheck --version`. A machine can hold a global copy and one in the project, and an upgrade of one leaves the other as it is. The `runner` setting in `.lawcheck/config.yaml` decides which copy the plugin starts ([Install](install.md#the-runner-setting)).

## 5. Update the plugin

Skip this step if you use no plugin. In Claude Code, run these two commands in a terminal, then start a new session:

```text
claude plugin marketplace update lawcheck-marketplace
claude plugin update lawcheck@lawcheck-marketplace
```

In Codex and GitHub Copilot CLI, update the plugin with the agent's own plugin command. In Codex, then open `/hooks` and trust the hook of Lawcheck again. Codex runs no changed hook until you do.

The setup skill of the plugin now writes the first law and nothing else. If an earlier version of the skill wrote `.lawcheck/advice.md` or `.lawcheck/target.md`, the file stays where it is. Keep it as a plan of your team, or delete it.

## 6. See the old findings

With `--full`, Lawcheck lists what it only counted in step 1:

```text
$ lawcheck check --full --base main
```

```output
lawcheck: PASS  1 changed file (against main)

debt (not from this change): 2 findings in 2 files
src/core/report.ts:2  warning[no-console]  writes to the terminal with console.log
  why:  Only the command layer writes to the terminal.
src/core/tax.ts:2  warning[no-console]  writes to the terminal with console.warn
```

0.1.0 listed line 2 of `src/core/report.ts` as an error of the change, and exited 1.

## 7. Make the rules enforced that waited

You may have a rule with `status: advisory` only because the old code breaks it. In 0.2.0 it can be enforced now. What it finds in old code is debt, and a new breach fails the change. Delete the `status` line of the rule ([Make the rule enforced](adopt-in-an-existing-repository.md#_9-make-the-rule-enforced)).

Five new forms are for later, once every machine, CI job and hook runs 0.2.0:

- the setting `base` in `.lawcheck/config.yaml`, on which 0.1.0 stops with `config-invalid`;
- the setting [`memory`](config.md#memory), for a repository with a file that needs more than 1,536 MiB, on which 0.1.0 stops with `config-invalid`;
- `scope: project` in the entry of a rule, for a [rule about the whole project](write-a-script-rule.md#_14-write-a-rule-about-the-whole-project), on which 0.1.0 stops with `law-invalid`;
- `language` in a type, for [files whose name has no ending](law.md#language), on which 0.1.0 stops with `law-invalid`;
- a `/` inside a brace of a pattern, such as `{apps/web,packages}/**`, on which 0.1.0 stops with `law-invalid`.

## From an alpha version

0.1.0 judges the code as 0.1.0-alpha.6 does, so from alpha.6 the steps above are the whole upgrade. In an install line that names `lawcheck@alpha`, write `@latest` in place of `@alpha`.

From an older alpha, first read the [Changelog](changelog.md) from the section above your version up to 0.1.0. Each section starts with "Before you upgrade" where a change needs something of you. Some of these changes stop a run:

- From alpha.5 or older, a `.lawcheck/config.local.yaml` that git tracks is [`config-invalid`](codes.md#config-invalid). Take it out of git with `git rm --cached .lawcheck/config.local.yaml`.
- From alpha.5 or older, each key of the `reviewer` section has a variable, such as `LAWCHECK_REVIEWER_MODEL`. A wrong value in one is `config-invalid` ([Variables](config.md#variables)).
- From alpha.4 or older, a rule may not have the id `law-from-unreachable`, `law-from-packages` or `not-a-signer`.
- From alpha.3 or older, a script rule that uses the network ends as `rule-crashed`. Keep the data it needs in a file of the repository.

From alpha.4 or older, Lawcheck also reports [uses](concepts.md#use) that your version did not. What it now finds in old code is debt. `lawcheck check --full` lists it, and it fails no change.

## If it goes wrong

- `lawcheck --version` still prints `0.1.0`: the command started the other copy. Upgrade the copy that the `runner` setting names, or start Lawcheck with the command of that setting, as in `npx --no-install lawcheck --version`.
- On the first day after the release, Yarn 4.15.0 and later refuse the install, `pnpm add` with pnpm 11 and later installs the version before it, and `pnpm install --frozen-lockfile` fails when the lockfile holds the new one ([Settings](config.md#runner)).
- CI finds something else than your machine: the job runs the version of the committed lockfile. Commit `package.json` and the lockfile.
- A check stops with `config-invalid` on the key `base` or `memory`, or with `law-invalid` on `scope`, on `language` or on a `/` inside a brace: a machine still runs 0.1.0. Upgrade it.
- A change passes and you expected an error on an old line: that is [step 1](#_1-decide-how-strict-the-gate-stays).

Next: [I want to](i-want-to.md)
