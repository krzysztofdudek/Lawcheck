# The Claude Code plugin

A [law](concepts.md#law) holds the architecture rules of a repository. The Claude Code plugin tells the agent how to work with it at the start of every session. `lawcheck explain <path>` gives the agent the law of one file. It also holds a skill that writes the first law of a repository ([The setup skill](#the-setup-skill)). Install the plugin with:

```text
claude plugin marketplace add krzysztofdudek/Lawcheck
claude plugin install lawcheck@lawcheck-marketplace
```

The marketplace offers the plugin of the last release of Lawcheck. A change of the plugin reaches you with the next release.

The plugin checks no file. The agent runs `lawcheck check` itself, as the text of the session start tells it, and an agent can skip that. A git hook or a CI job that runs `lawcheck check` judges the code on each commit, push or pull request. Set one up as [CI and git hooks](ci.md) says.

The plugin does not hold Lawcheck. It starts Lawcheck with the command that the `runner` setting of `.lawcheck/config.yaml` names ([Settings](config.md#runner)). Install Lawcheck where that command finds it. For the default `global`, that install is `npm i -g lawcheck`.

The plugin runs on Linux, macOS and Windows. It needs `node` on the `PATH`.

A hook is a command that Claude Code runs at an event. The plugin has one, at the start of a session ([SessionStart](#sessionstart)). It runs Lawcheck on your machine. With a `runner` setting other than `global`, the package manager starts Lawcheck from the repository's own files. These files can name a program of the repository, such as `yarnPath` in `.yarnrc.yml` or a committed `node_modules/.bin/lawcheck`. The hook then runs the program that those files name. Use the plugin only in a repository whose code you would run yourself.

The same plugin works in Codex ([Lawcheck in Codex](codex-cli.md)), in GitHub Copilot CLI ([Lawcheck in GitHub Copilot CLI](copilot-cli.md)) and in Antigravity CLI ([Lawcheck in Antigravity CLI](antigravity.md)). The output of a hook in Copilot CLI has no field for a message to you. The plugin therefore asks the agent to pass its message on to you.

Cursor loads the plugin for Claude Code through its support for Claude Code plugins. No session of Cursor has run it ([Lawcheck in Cursor](cursor.md)).

For another coding agent, write one line in its instructions file. The agent then runs `lawcheck prime` at the start of a session ([Other coding agents](other-agents.md)).

## SessionStart

The hook runs `node` on the plugin's `hooks/lawcheck-hook.mjs` when a session starts, resumes, is cleared or compacted. It starts `lawcheck prime` with the command of the `runner` setting. The agent gets what `prime` prints.

The hook looks for `.lawcheck/law.yaml` in the folder where the session runs, then in each folder above it. The first folder that holds the file is the root of the law. A `law.yaml` that is a folder counts too, and the hook then hands the agent the error that `lawcheck prime` prints.

A law can have a [reviewer rule](concepts.md#reviewer-rule) while `.lawcheck/config.yaml` sets no reviewer. In that case `prime` tells the agent so. The hook also sends you a message when the session starts, and not again when the session resumes or is compacted:

```text
Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain lawcheck check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; lawcheck docs providers lists the choices.
```

Without a law, the agent gets two lines. The first says that the plugin is on and the folder has no law. The second tells the agent to write no law the user did not ask for, and to start the setup skill when the user asks for one ([The setup skill](#the-setup-skill)).

When the `runner` setting holds a value outside the five of [Settings](config.md#runner), the hook tells the agent to read `.lawcheck/law.yaml` and to tell the user that the setting is wrong.

If `prime` does not run, the hook gives the agent three things:

- the reason;
- the line that installs Lawcheck for the `runner` setting, such as `npm i -g lawcheck`;
- the advice to read `.lawcheck/law.yaml` until a new session starts.

Claude Code gives the hook 30 seconds. After 25 seconds, the hook stops Lawcheck and every child process that Lawcheck started. It uses the last five seconds to end.

The hook hands the agent at most 9,000 characters. From a longer output, it keeps the first line, the `next:` line and as many lines between them as fit. A line `... <n> more lines not shown` stands in place of the rest, or `... 1 more line not shown` for one line. The hook cuts each line longer than 2,000 characters. At the cut, it says how many characters it left out.

A hook that fails inside its own code prints `Lawcheck plugin:` and the cause on standard error. It then exits 1. The hook exits 0 in every other case.

The plugin has no settings, and it keeps no file.

## The setup skill

The plugin holds one skill, `lawcheck:setup`. The law it writes can forbid correct new code, or leave out a boundary that your project wrote down. Read each type, list and rule it writes before you commit `.lawcheck/`. You start it by typing `/lawcheck:setup`, or the agent starts it when you ask for a law in your own words. The skill runs `lawcheck docs agent-setup` and follows that page. Its steps therefore match the Lawcheck you installed. The agent asks its questions with the question tool of Claude Code. Its last message names the next step. In a repository that already has a law, `/lawcheck:setup` alone says so and changes nothing.

The skill writes down the code as it is. To redesign the code, use [Drawing Board](https://github.com/krzysztofdudek/DrawingBoard), a skill that takes a change through design and architecture into the law.

The page `agent-setup` comes with Lawcheck, and the plugin does not hold Lawcheck. A Lawcheck older than the plugin lacks that page. The skill then asks you to update Lawcheck.

Next: [Files Lawcheck reads and writes](files.md)
