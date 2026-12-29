# Other coding agents

Gemini CLI and other coding agents work with Lawcheck through one line in their instructions file. That line tells the agent to run `lawcheck prime` at the start of every session. The text that `lawcheck prime` prints is the primer. The primer says how to work with the [law](concepts.md#law) and names no type and no rule of it. It tells the agent to run `lawcheck explain <path>` before it changes a file, and `lawcheck check` after each change.

Lawcheck has a plugin for Claude Code, Codex, GitHub Copilot CLI and Antigravity CLI ([Lawcheck in Claude Code](claude-code.md), [Lawcheck in Codex](codex-cli.md), [Lawcheck in GitHub Copilot CLI](copilot-cli.md), [Lawcheck in Antigravity CLI](antigravity.md)). Cursor loads the one of Claude Code through its support for Claude Code plugins, and no session of Cursor has run it ([Lawcheck in Cursor](cursor.md)). With every agent, Lawcheck checks an edit only when the agent runs `lawcheck check`.

The outputs below come from a repository with this law. Its [script rule](concepts.md#script-rule) `no-console` is the rule of [The first type and the first rule](first-law.md):

```yaml
lawcheck: 0.1.0

rules:
  no-console:
    why: Only the command layer writes to the terminal.

types:
  library:
    about: The code every command shares.
    paths: ["src/core/**"]
    rules: [no-console]
  command:
    about: The entry points of the command line.
    paths: ["src/cli/**"]
```

## 1. Add one line to the instructions file

Put this line in the file your agent reads at the start of a session, such as `AGENTS.md`:

```text
Run `lawcheck prime` at the start of every session and follow it.
```

When a project starts Lawcheck through its package manager, the line names that command, such as `pnpm exec lawcheck prime`. Write the same package manager into the `runner` setting of `.lawcheck/config.yaml`, such as `runner: pnpm` ([Settings](config.md#runner)).

## 2. See what the agent reads

```text
$ lawcheck prime
```

```output
Lawcheck checks this repository's code against its law: the types of its files, the rules each type keeps, and which types may use which. The law is .lawcheck/law.yaml, with one file for each rule in .lawcheck/rules/. The law here: 2 types, 1 rule.

How to work here
- Before you create or change a file, run lawcheck explain <path>, once for each file. It prints the type of the file, what that type may use and the rules it keeps. This text leaves them out.
- After you change code, run lawcheck check. No plugin runs it for you, and a git hook or CI, where the repository has one, judges by the same check. If it says "no base", run lawcheck check --base <the branch you started from>.
- Exit 0: nothing blocks, and warnings are advice. Exit 1: the code breaks the law, so fix the code. Exit 2: Lawcheck or the law is broken, so fix what the error names and not the code.
- Never report work as done while lawcheck check exits 1.
- A failing run ends with a next line. Do what it says. When it asks for something listed below as the user's, or a finding cannot be fixed in the code, ask the user.
- A check blocks on what your change brings. Older findings are debt, also in a file you changed. Leave debt unless the user asks.
- After you change the law or a rule file, run lawcheck check --full and tell the user how many findings of debt it lists.

Only on the user's word
- a waiver comment: lawcheck-waive <rule> -- <reason> (lawcheck docs waivers), or taking a rule off a type
- deleting a rule, or changing its status, its scope or its why
- any edit of .lawcheck/verdicts or of .lawcheck/config.yaml
- lawcheck guard commit, push or ci

You may, unasked, unless this project's instructions keep the law from you
- add a type for a new kind of file, or make a type finer
- write a rule the user asked for. Try it before it goes into the law: lawcheck try --rule-file <file> --types <ids>. Before a script rule reads the syntax tree, run lawcheck explain <path> --tree on a real file of that language. What a rule gets: lawcheck docs script-rules.

More: lawcheck docs
```

The part `Only on the user's word` lists the changes that the agent leaves to you:

- a [waiver](concepts.md#waiver);
- taking a [rule](concepts.md#rule) off a [type](concepts.md#type);
- deleting a rule, or changing its `status`, its `scope` or its `why`;
- an edit of `.lawcheck/verdicts` or of `.lawcheck/config.yaml`.

For a law with `may_use`, the part also holds widening a `may_use` list. For a law with `may_use`, [`required`](law.md#required) or [`ignored`](law.md#ignored), it holds adding a pattern to `ignored` and taking a pattern from `required`. A pattern of `ignored` takes a file out of the `may_use` list in force. For a law with [reviewer rules](concepts.md#reviewer-rule), it also holds `lawcheck check --review --again` and a `--max-calls` above [`reviewer.max_calls`](config.md).

When git ignores `.lawcheck/law.yaml`, no commit carries the law. The primer then says so under its first paragraph, and asks the agent to tell you once.

The first paragraph ends with the number of types and rules of the law. Those numbers are all that differs between the text for a large law and for a small one. `lawcheck explain <path>` tells the agent what holds for one file.

Without a law, `lawcheck prime` prints two lines and exits 0. The first line says that the folder has no law. The second says that the agent starts a law only when you ask, by the steps of [Let a coding agent write the first law](agent-setup.md).

## 3. See a failed check as the agent does

The primer tells the agent to run `lawcheck check` after each change of code. On a branch where `src/core/total.ts` calls `console.log`, the agent runs:

```text
$ lawcheck check --base main
```

```output
lawcheck: FAIL  1 error in 1 changed file (against main)

src/core/total.ts:2  error[no-console]  writes to the terminal with console.log
  why:  Only the command layer writes to the terminal.

next: fix src/core/total.ts:2
```

The check exits 1. The primer tells the agent that exit 1 means "fix the code". The `next:` line names the first line to fix. Exit 2 means that Lawcheck or the law is broken. For exit 2, the primer tells the agent to fix what the error names, not the code.

## 4. Check in CI what the agent skips

An agent can skip the check that the primer asks for after each change. Run the same check in a CI job or a git hook ([CI and git hooks](ci.md)). That check finds the errors of a change before you merge it, whether the agent checked the change or not.

## 5. Let the agent write the first law

In a repository with no law, tell the agent this line:

```text
Run `lawcheck docs agent-setup` and follow it.
```

The agent describes the folders as types, writes down which type uses which today, and asks you before it forbids a use that the code already makes. It changes nothing outside `.lawcheck/`, except the git hook or the CI job you say yes to. It commits nothing unless you ask ([Let a coding agent write the first law](agent-setup.md)).

## If it goes wrong

- The shell finds no `lawcheck` when the agent runs it, because the project keeps Lawcheck as a dev dependency. A dev dependency is not on the `PATH`. Write the command of your package manager, such as `pnpm exec lawcheck prime`, in the line of the instructions file ([Add one line to the instructions file](#_1-add-one-line-to-the-instructions-file)). When the `runner` setting names your package manager, the first line of the primer gives the same command.
- The agent says it is done while `lawcheck check` exits 1. The primer forbids it, and no plugin of Lawcheck stops an agent. A CI job that runs `lawcheck check` fails the change ([Check in CI what the agent skips](#_4-check-in-ci-what-the-agent-skips)).
- `lawcheck check` says "no base". The primer tells the agent to pass `--base` with the branch it started from.
- The law is not valid. `prime` prints the primer without its part about the law, then the errors. It exits 2.

Next: [CI and git hooks](ci.md)
