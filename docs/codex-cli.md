# Lawcheck in Codex

The Lawcheck plugin for Codex CLI tells the agent how to work with your [law](concepts.md#law) at the start of every session. The agent then asks `lawcheck explain <path>` what holds for a file before it changes the file, and checks its code with `lawcheck check`.

## 1. Install Lawcheck

The plugin ships without Lawcheck. It starts the `lawcheck` program on your `PATH`, unless the `runner` setting in `.lawcheck/config.yaml` names another command ([Settings](config.md#runner)). Install Lawcheck with npm:

```text
$ npm install --global lawcheck
```

## 2. Add the plugin

Run these two commands in a terminal:

```text
codex plugin marketplace add krzysztofdudek/Lawcheck
codex plugin add lawcheck@lawcheck-marketplace
```

Then start `codex` in the repository and type `/hooks`. Trust the hook of Lawcheck there. A hook is a command that Codex runs at a set moment of a session, here its start. Codex runs no hook of a plugin until you trust it. At the start of a session, Codex warns you about hooks that wait for your review, and the warning tells you to open `/hooks` ([Codex's page on hooks](https://learn.chatgpt.com/docs/hooks), read on 2026-11-24). An update of the plugin can change the hook, or a script that it runs. After that update, trust the hook again in `/hooks`.

The hook needs `node` on the `PATH`. The hook runs the `lawcheck` program on your machine, with your rights. With a `runner` setting other than `global`, the files of the repository choose that program ([Settings](config.md#runner)). Use the plugin only in a repository whose code you would run yourself.

## 3. Start a session

The plugin gives the agent the text that `lawcheck prime` prints. It does so at four moments: when a session starts, when you resume one, after `/clear`, and after Codex compacts the conversation into a summary. The text says how to work in this repository, which steps need your word, and how to ask what holds for a file. You read the same text with:

```text
$ lawcheck prime
```

## 4. Set up the gate

The plugin checks no file. The agent runs `lawcheck check` itself, as the text of the session start tells it, and an agent can skip that. A git hook or a CI job that runs `lawcheck check` judges the code on each commit, push or pull request. Set one up as [CI and git hooks](ci.md) says.

## 5. Write the first law

The plugin holds one skill, `lawcheck:setup`. A skill is a set of instructions that the agent follows for one task. This skill writes the first law of a repository with you. It changes nothing outside `.lawcheck/`, except a CI job you ask for. Type `$lawcheck:setup` in Codex, followed by what you want, or ask the agent for a law in your own words: the agent can start the skill itself. In a folder with no law, the plugin tells the agent to write no law you did not ask for. The skill can also give you advice on the architecture of your code, or plan a target: the law your code should reach. You ask for either in the words you type after the command. [The setup skill](plugin.md#the-setup-skill) says what the skill does. The agent asks its questions in a message. Its last message names the next step.

## What this integration does not do

- It checks no file and sends no agent back. The gate of [CI and git hooks](ci.md) checks the code.
- Codex runs the plugin's hook only after you trust it in `/hooks`. After an update changes the hook, it needs your trust again.
- It has no switch for the setup skill, and no settings.
- It is not in Codex's own directory of plugins. It comes from the marketplace of the Lawcheck repository.
- `codex exec` runs Codex with no interactive window. It does not print the plugin's message for you. The agent still gets every text.

On 2026-11-23 an earlier version of the plugin, which also checked files, ran in real sessions of Codex CLI 0.171.0 on Linux. The law reached the agent in 10 of the 10 sessions that ran the whole plugin. No session ran on macOS or Windows.

## If it goes wrong

- Nothing happens in a session. Codex skips a hook you have not trusted. Type `/hooks` and trust the hook of Lawcheck.
- The agent gets the message that `lawcheck prime` did not run because `lawcheck was not found`. The plugin starts Lawcheck with the command of the `runner` setting, and it found no Lawcheck there. By default that command is `lawcheck` on your `PATH`. Install Lawcheck as [Install Lawcheck](#_1-install-lawcheck) says, then start a new session.
- The agent said it was done, and the code breaks the law. The plugin checks no file. Set up the gate of [CI and git hooks](ci.md).

Next: [Lawcheck in GitHub Copilot CLI](copilot-cli.md)
