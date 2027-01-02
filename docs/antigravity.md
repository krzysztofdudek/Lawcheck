# Lawcheck in Antigravity CLI

The Lawcheck plugin for Antigravity CLI tells the agent how to work with your [law](concepts.md#law) at the start of a session. The agent then asks `lawcheck explain <path>` what holds for a file before it changes the file, and checks its code with `lawcheck check`. This page covers the `agy` program in a terminal. It does not cover the Antigravity editor.

`agy` can also be the [reviewer](providers.md#antigravity-cli) of your reviewer rules, with or without the plugin.

The plugin and the reviewer were tried with `agy` 1.6.5 on Linux, with a signed-in Google account, in print mode (`agy -p`). The plugin was installed from a folder of a checkout. The text of the session start reached the session. `/setup`, with every permission granted, wrote a law of three types that `lawcheck check` passed, on a repository of 13 files. It asked no question there.

No interactive session was tried, and no install from the address below. This page therefore does not say whether an agent asks `lawcheck explain` before it changes a file.

## 1. Install Lawcheck

The plugin ships without Lawcheck. It starts the `lawcheck` program on your `PATH`, unless the `runner` setting in `.lawcheck/config.yaml` names another command ([Settings](config.md#runner)). Install Lawcheck with npm:

```text
$ npm install --global lawcheck
```

## 2. Add the plugin

Run this command in a terminal:

```text
agy plugin install https://github.com/krzysztofdudek/Lawcheck/tree/v0.3.1/plugin
```

`agy plugin list` then shows `lawcheck` as enabled. A hook is a command that Antigravity CLI runs at a set moment of a session, here its start. The plugin's hook runs in every session you start after that. For a newer release, run the command again with the tag of that release.

The hook needs `node` on the `PATH`. The hook runs the `lawcheck` program on your machine, with your rights. With a `runner` setting other than `global`, the files of the repository choose that program ([Settings](config.md#runner)). Use the plugin only in a repository whose code you would run yourself.

## 3. Start a session

At the start of a session, the plugin gives the agent the text that `lawcheck prime` prints. The text says how to work in this repository, which steps need your word, and how to ask what holds for a file. You read the same text with:

```text
$ lawcheck prime
```

In Antigravity CLI, the output of a hook at the start of a session has no field for a message to you. Your law may have a [reviewer rule](concepts.md#reviewer-rule) while `.lawcheck/config.yaml` sets no reviewer. Then the text of the session start asks the agent to tell you so in its first answer.

## 4. Set up the gate

The plugin checks no file. The agent runs `lawcheck check` itself, as the text of the session start tells it, and an agent can skip that. A git hook or a CI job that runs `lawcheck check` judges the code on each commit, push or pull request. Set one up as [CI and git hooks](ci.md) says.

## 5. Write the first law

The plugin holds one skill, `setup`. A skill is a set of instructions that the agent follows for one task. This skill writes the first law of a repository with you. It changes nothing outside `.lawcheck/`, except the git hook or the CI job you say yes to. Antigravity CLI types a skill without the name of its plugin, so type `/setup`, or ask the agent for a law in your own words. [The setup skill](plugin.md#the-setup-skill) says what the skill does.

## What this integration does not do

- It checks no file and sends no agent back. The gate of [CI and git hooks](ci.md) checks the code.
- It writes nothing to you itself. It asks the agent to tell you, and the agent may put the message in its own words.
- It has no settings.
- It is not in Google's list of plugins. You install it from the Lawcheck repository on GitHub.
- No session of Antigravity CLI has run the plugin on macOS or Windows, so this page does not say whether it runs there. The reviewer was not tried there either.

## If it goes wrong

- Nothing happens in a session. Run `agy plugin list`, and enable `lawcheck` with `agy plugin enable lawcheck` when it shows as disabled.
- The agent gets the message that `lawcheck prime` did not run because `lawcheck was not found`. The plugin starts Lawcheck with the command of the `runner` setting, and it found no Lawcheck there. By default that command is `lawcheck` on your `PATH`. Install Lawcheck as [Install Lawcheck](#_1-install-lawcheck) says, then start a new session.
- The agent said it was done, and the code breaks the law. The plugin checks no file. Set up the gate of [CI and git hooks](ci.md).

Next: [Lawcheck in Cursor](cursor.md)
