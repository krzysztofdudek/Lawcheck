# Upgrade Lawcheck

This page takes a repository from 0.2.0 to 0.3.1. Lawcheck 0.3.1 reads the law, the settings and the recorded passes of 0.2.0 as they are, so the upgrade needs no new review. From 0.3.0, there is nothing to change: install 0.3.1, as in [step 2](#2-install-031-everywhere). From 0.1.0, start with [From 0.1.0](#from-010).

## 1. See what can stop a change that passed

This concerns a repository with pnpm. 0.2.0 read an import of a package of the same repository as a package from outside when `package.json` did not declare it. So `may_use` did not see it. 0.3.0 judges that import.

In this example, `packages/web` imports `@shop/db` and declares no dependency. The type `web` may use only itself. 0.2.0 passes the change, and 0.3.0 fails it:

```text
$ lawcheck check --base main
```

```output
lawcheck: FAIL  1 error in 1 changed file (against main)

packages/web/src/page.ts:1  error[forbidden-use]  web may not use db (packages/db/src/index.ts); its may_use is [web]
  why:  a type's may_use names every type its files may use

next: fix packages/web/src/page.ts:1
```

Remove the import, or add the type to `may_use` once your team agrees. A declaration in `package.json` changes nothing here, since `may_use` judges a declared import too.

A script that reads Lawcheck's output can also need a change:

- `lawcheck doctor` has a tenth check, `guard`.
- `lawcheck check` prints each error, also past 50 findings.

## 2. Install 0.3.1 everywhere

Run the install line with `@latest` on each machine and in CI:

| Installed | Upgrade with |
|---|---|
| globally | `npm install --global lawcheck@latest` |
| with npm | `npm install --save-dev lawcheck@latest` |
| with pnpm | `pnpm add --save-dev lawcheck@latest` |
| with Yarn | `yarn add --dev lawcheck@latest` |
| with Bun | `bun add --dev lawcheck@latest` |

Without `@latest`, npm and pnpm keep to the range in `package.json`. The range `^0.2.0` leaves out 0.3.1, so 0.2.0 stays.

In a project, commit `package.json` and the lockfile. The CI job, the hooks and each machine then run the same version.

`lawcheck --version` prints the version that runs. In a project, start Lawcheck through the package manager, as in `pnpm exec lawcheck --version`. The `runner` setting in `.lawcheck/config.yaml` decides which copy the plugin starts ([Install](install.md#the-runner-setting)).

If you use a plugin, update it. In Claude Code, run these two commands in a terminal, then start a new session:

```text
claude plugin marketplace update lawcheck-marketplace
claude plugin update lawcheck@lawcheck-marketplace
```

In Codex and GitHub Copilot CLI, use the agent's own plugin command. If Codex then asks, open `/hooks` and trust the hook of Lawcheck again: it runs no changed hook until you do.

## 3. Look once at what the new version finds

Run these two commands:

- `lawcheck check --full` lists what the whole repository holds, such as a pnpm import that stood before your change. It counts as [debt](concepts.md#debt).
- `lawcheck doctor` notes in its check `guard` when nothing runs `lawcheck check` by itself.

`lawcheck explain <file> --uses` shows each use of one file and whether `may_use` allows it.

A script rule that collects something over several files can miss findings when the files to judge hold a file over 1 MiB beside shorter ones ([Calls](script-rules.md#calls)).

## 4. Switch on what is new

Each of these is optional:

- **A hook or a CI job.** `lawcheck guard commit`, `lawcheck guard push` or `lawcheck guard ci --law own|base|both` makes it run the check ([Run the check by itself](guard.md)).
- **Several reviewers under names.** A cheap model can judge most rules and a stronger one a few ([Several reviewers](config.md#several-reviewers)).
- **Your own data files.** `data: [".avsc"]` at the top of the law stops the `uses-not-read` warning for them ([The law file](law.md)).

Before you write `data` at the top of the law, `reviewer` on a rule or `reviewers` in the config, finish step 2 everywhere. 0.2.0 stops on each of them, with `law-invalid` or `config-invalid`.

When the law holds `data` or `reviewer`, write `lawcheck: 0.3.0` in it. `lawcheck check` prints a note until you do.

A config with one `reviewer:` needs no change. A rule that you give a `reviewer` needs a new review.

## From 0.1.0

The steps above do not cover what 0.2.0 changed, such as a gate that passes old findings and a plugin that checks no file. Read the section of 0.2.0 in the [Changelog](changelog.md), from "Before you upgrade", and do what it asks. Then follow this page. From an alpha version, read each section above yours.

## If it goes wrong

- `lawcheck --version` still prints `0.2.0`: the command started the other copy. Upgrade the copy that the `runner` setting names.
- On the first day after the release, Yarn 4.15.0 and later refuse the install, `pnpm add` with pnpm 11 and later installs the version before it, and `pnpm install --frozen-lockfile` fails when the lockfile holds the new one ([Settings](config.md#runner)).
- A check stops with `law-invalid` on `data` or `reviewer`, or with `config-invalid` on `reviewers`: a machine or a CI job still runs 0.2.0. Upgrade it.

Next: [I want to](i-want-to.md)
