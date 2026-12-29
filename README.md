# Lawcheck

## Your AI agent must follow your rules.

<picture><source media="(max-width: 600px)" srcset="https://chrisdudek.com/toolbox/lawcheck/story-tall.png"><img src="https://chrisdudek.com/toolbox/lawcheck/story.png" alt="A picture of three fields. You write a rule. .lawcheck/law.yaml says: Only the billing code may send refunds. Your agent breaks it. Line 7 of src/core/cancel.ts calls stripe.refunds.create(), and the agent says: “Done! All tests pass.” Lawcheck stops it. git commit: Commit refused. Line 7 sends a refund. Only the billing code may send refunds."></picture>

Lawcheck is an open-source command-line tool that checks the code of your AI agent against your rules, in a git hook and in CI.

```sh
npm install --global lawcheck
```

## The same story, file by file

This is an example, a small shop. Its refund rule, the agent's change and the answer of Lawcheck are below, whole.

Your rules are listed in one file, the law. It says which kinds of files you have, what each kind may use, and which rules it keeps:

```yaml
lawcheck: 0.1.0

rules:
  no-refunds:
    why: Only the billing code may send refunds.

types:
  api:
    about: The HTTP handlers.
    paths: ["src/api/**"]
  core:
    about: The business logic.
    paths: ["src/core/**"]
    may_use: [core]
    rules: [no-refunds]
```

The agent's code in `src/core/cancel.ts` imports a reply helper from the HTTP layer. Three lines name the refund, and only line 7 sends the money. The file belongs to the business logic, not to billing.

```ts
import { toReply } from "../api/orders.ts";
import { log, stripe } from "./clients.ts";

// stripe.refunds.create() belongs to billing.
export async function cancel({ id, charge }: Order) {
  log("billing calls stripe.refunds.create()");
  await stripe.refunds.create({ charge });
  return toReply(id);
}
```

The script rule is a JavaScript file, `.lawcheck/rules/no-refunds.mjs`. The rule reads the syntax tree, so a comment or a string that names the call is no finding.

```js
export async function check({ files: [file] }) {
  const { root } = await file.tree();
  const findings = [];
  const visit = (node) => {
    if (node.type === 'call_expression') {
      const [called] = node.children;
      if (file.text.slice(called.start, called.end) === 'stripe.refunds.create') {
        findings.push({ line: node.line, message: 'sends a refund' });
      }
    }
    node.children.forEach(visit);
  };
  if (root) visit(root);
  return findings;
}
```

Lawcheck found two errors. The import on line 1 breaks the law as well, because the business logic may use only its own files.

```text
$ lawcheck check src/core/cancel.ts
lawcheck: FAIL  2 errors in 1 named file

src/core/cancel.ts:1  error[forbidden-use]  core may not use api (src/api/orders.ts); its may_use is [core]
  why:  a type's may_use names every type its files may use
src/core/cancel.ts:7  error[no-refunds]  sends a refund
  why:  Only the billing code may send refunds.

next: fix src/core/cancel.ts:1
```

## Start in five steps

Lawcheck needs Node 24 or later and git 2.34 or later.

1. Install the tool: `npm install --global lawcheck`.
2. Add the plugin to your agent, then start a new agent session: `claude plugin marketplace add krzysztofdudek/Lawcheck` and `claude plugin install lawcheck@lawcheck-marketplace`.
3. Create the law at the root of your repository: `lawcheck init` creates an empty `.lawcheck/law.yaml`. Then type `/lawcheck:setup` in Claude Code (`$lawcheck:setup` in Codex, `/setup` in Antigravity CLI), and the agent describes your folders as types. It starts from the rules in your `CLAUDE.md`, `AGENTS.md` and linter config, asks you before it forbids a use the code already makes, and changes nothing outside `.lawcheck/` but the git hook or the CI job you say yes to. To practise first on a new repository with no agent, `lawcheck docs quick-start` walks you to a finding by hand.
4. Check before every commit. These commands make a git hook. When the check fails, git makes no commit, and your agent reads which line broke which rule.

   ```sh
   mkdir -p .githooks
   printf '#!/bin/sh\nlawcheck check --base main\n' > .githooks/pre-commit
   chmod +x .githooks/pre-commit
   git config core.hooksPath .githooks
   ```

   - Put the name of your main branch in place of `main`. When git knows no such branch, the hook blocks every commit.
   - The commands need a POSIX shell. On Windows, use Git Bash.
   - Commit `.githooks/pre-commit`, and run the last command again in each clone. Git does not copy that setting.
   - If you have hooks already, such as Husky's, the last command turns them off. Add only the line `lawcheck check --base main || exit 1` to your own pre-commit hook instead.
   - If your code already keeps the law, the check passes; to see a finding, import a file the law forbids, such as an HTTP handler into the business logic. None of this needs a model or a key.
5. Check every pull request. The CI job also checks a change whose commits skipped the hook. It runs the Lawcheck of your project, so run `npm install --save-dev lawcheck` there first. `lawcheck docs ci` has the whole job.

- Codex and GitHub Copilot CLI install the same plugin with their own two commands: `lawcheck docs codex-cli` and `lawcheck docs copilot-cli`. Antigravity CLI installs it with one: `lawcheck docs antigravity`.
- Any other agent gets one line in its instructions file, `Run lawcheck prime at the start of every session and follow it.`, and needs no plugin.
- The plugin checks no file, so set up the gate too, as in steps 4 and 5. The plugin's hook is a plain script in [plugin/hooks](plugin/hooks), and `lawcheck docs plugin` says what it does.
- A script rule is your repository's own code: it can read every file under the root, and it cannot open a network connection.

## What a rule can say

There are three kinds of rules. Two of them never call an AI model.

- **Which code may use which.** “Business logic may not use the HTTP handlers.” The law holds your module boundaries and dependency rules. This one takes one line: `may_use: [core]`. Lawcheck follows the imports and the other uses in your code to the files they reach. It names the ones it finds that the law does not allow. A use that could name several files is a finding only when `may_use` forbids all of them.
- **What a small script can find.** “No `console.log` in the business logic.” A script rule is a JavaScript module of your own that gets one file at a time, or the whole project at once, and returns findings, each with its line when it has one. It can read the file's syntax tree in each of the seventeen languages, so it holds what an import boundary cannot say, such as `fetch` called only in the API layer. The refund rule above is such a script. [Write the first one](docs/first-law.md).
- **What only a reader can judge.** “Every error says what to do next.” You write this rule in plain words. A model judges the changed files, one at a time, when you run `lawcheck check --review`. Lawcheck saves each pass, and a later check reads the saved pass instead of calling the model, until the file or the rule changes. You commit what the model passed, in `.lawcheck/verdicts`, so CI calls no model unless you set it up to review. You pick one of ten providers: `anthropic`, `openai`, `google`, `openai-compatible`, a local `ollama`, or the `claude-code`, `codex`, `gemini-cli`, `copilot-cli` and `antigravity-cli` programs with their own sign-in. You pay the provider you pick, or you run a local Ollama.

## Your tests do not see this

Without a rule that is checked, an agent breaks it quietly. In a small pilot, 8 of 20 Claude Code sessions with no rule written down made the business logic import the HTTP handlers, and all 10 tests still passed ([one of the changes](film/takes/a09/change.diff)). That was one agent and one task, without Lawcheck. It illustrates the problem and does not show that Lawcheck solves it.

## Why not `CLAUDE.md`?

Your agent reads it. Nothing checks the code against it. Keep it for the way your agent works, such as “run the tests before you finish”. `AGENTS.md` is good for that too. A rule about files belongs in the law. The agent asks `lawcheck explain <path>` what holds for a file, and a program compares the code with it.

## Why not your linter?

If your linter holds the rule already, keep your linter. eslint-plugin-boundaries, import-linter and ArchUnit each hold such rules for one language. Lawcheck keeps one law for a backend in Go and a front end in TypeScript. [Lawcheck and the tools you already use](docs/other-tools.md)

## Where it runs

- In your agent. Claude Code, Codex, GitHub Copilot CLI and Antigravity CLI have a plugin. Any other agent gets one line in its instructions file. When a session starts, the plugin tells the agent how to work with the law, and the agent runs `lawcheck check` itself.
- In a git hook. A failed check stops the commit. Your agent reads which line broke which rule.
- In CI. `lawcheck check --base origin/main` checks what a pull request changes, and the rules about the whole project. It needs no key and calls no model.
- In your code. Lawcheck reads imports and other uses in seventeen languages: TypeScript, JavaScript, Python, Go, Rust, Java, Kotlin, C#, C, C++, PHP, Ruby, Swift, CSS, SCSS, HTML and shell scripts.
- On your computer. Linux, macOS and Windows, with Node 24 or later. Without rules in plain words, Lawcheck needs no account and no network.
- For free. Lawcheck costs nothing. It is open source under the [MIT license](LICENSE).

## Your old code does not block you

You can write a rule today that your code already breaks. The check still passes. The check fails on what a change brings. What broke the rule before is debt, also in a file you edit. The option `--full` lists the debt, which does not fail the run unless you pass `--strict`. Some rules can fail on an older breach too. A rule in plain words and a script that reads files itself judge a changed file whole. A rule about the whole project judges all of it. [What counts as new](docs/change.md)

Sometimes one line has to break a rule. A [waiver](docs/waivers.md) beside that line, `lawcheck-waive <rule> -- <reason>`, holds your reason, and the check notes each change that adds one or edits the law.

## What it does not do

- It does not test your code. Lawcheck does not judge what your code does. Your tests do that.
- It does not fix your code. It names the file, the line and the rule. Your agent does the repair.
- The plugin checks no file. Without a git hook or a CI job, Lawcheck checks the code only when you or the agent run `lawcheck check`.
- A hook can be skipped. An agent can commit with `git commit --no-verify`. CI still checks the pull request. The hook also reads the files in your folder, not the ones you staged.
- A pull request can edit its own law. In CI, your team chooses which law judges it: the change's own, the base's or both (`lawcheck docs ci`).
- Lawcheck does not read every form of use. It misses an `import()` of a variable, `importlib.import_module`, reflection, and a Java call written by its full name with no import, such as `com.shop.Util.run()`. It neither judges nor counts a use it does not read. `lawcheck docs languages` lists the forms for each language.

## Documentation, license and author

- Set it up: [break a first rule by hand](docs/quick-start.md), [let your agent write the first law](docs/agent-setup.md), [bring rules into old code](docs/adopt-in-an-existing-repository.md), [check pull requests in CI](docs/ci.md).
- Write a rule: [forbid one layer to use another](docs/forbid-a-use.md), [write a script rule](docs/write-a-script-rule.md), [write a rule in plain words](docs/write-a-reviewer-rule.md), [fix a rule that finds too much](docs/false-alarm.md).

The documentation is at https://chrisdudek.com/toolbox/lawcheck/docs and in the terminal: `lawcheck docs`. The page of Lawcheck is at https://chrisdudek.com/toolbox/lawcheck. Lawcheck's own law is in [.lawcheck/](.lawcheck): 19 rules over 55 types, and `npm test` checks the code against it. [The contributing guide](CONTRIBUTING.md) says how to report a bug, and [the security policy](SECURITY.md) how to report a vulnerability privately.

Lawcheck is free and open source under the [MIT license](LICENSE). Made by [Krzysztof Dudek](https://chrisdudek.com).

I build software with coding agents. The rules hold the structure, and the tests check the behavior. I have worked this way in real client work for many months, with [Yggdrasil](https://github.com/krzysztofdudek/Yggdrasil), an older tool of mine.
