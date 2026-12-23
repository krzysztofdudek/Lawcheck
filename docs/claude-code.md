# Lawcheck in Claude Code

The Lawcheck plugin for Claude Code tells the agent how to work with your [law](concepts.md#law) at the start of every session. The agent then asks `lawcheck explain <path>` what holds for a file before it changes the file, and checks its code with `lawcheck check`.

## 1. Install Lawcheck

The plugin ships without Lawcheck. It starts the `lawcheck` program on your `PATH`, unless the `runner` setting in `.lawcheck/config.yaml` names another command ([Settings](config.md#runner)). Install Lawcheck with npm:

```text
$ npm install --global lawcheck
```

## 2. Add the plugin

Run these two commands in a terminal:

```text
claude plugin marketplace add krzysztofdudek/Lawcheck
claude plugin install lawcheck@lawcheck-marketplace
```

Then start a new Claude Code session in the repository. The plugin works through one hook. A hook is a command that Claude Code runs at a set moment of a session, here its start. The hook needs `node` on the `PATH`. The hook runs the `lawcheck` program on your machine, with your rights. With a `runner` setting other than `global`, the files of the repository choose that program ([Settings](config.md#runner)). Use the plugin only in a repository whose code you would run yourself.

## 3. Start a session

The plugin gives the agent the text that `lawcheck prime` prints, at these moments:

- when a session starts;
- when you resume a session;
- after `/clear`;
- after Claude Code compacts the conversation into a summary.

The text says how to work in this repository, which steps need your word, and how to ask what holds for a file. [Other coding agents](other-agents.md) shows the whole text. You read the same text with:

```text
$ lawcheck prime
```

## 4. Set up the gate

The plugin checks no file. The agent runs `lawcheck check` itself, as the text of the session start tells it, and an agent can skip that. A git hook or a CI job that runs `lawcheck check` judges the code on each commit, push or pull request. Set one up as [CI and git hooks](ci.md) says.

## 5. Let the agent write the first law

In a repository with no law, type this in a session:

```text
/lawcheck:setup
```

The command starts the setup skill of the plugin. A skill is a set of instructions that the agent follows for one task. The agent can also start this skill when you ask it for a law in your own words. It writes no law you did not ask for. The skill follows [Let a coding agent write the first law](agent-setup.md). It describes the folders as [types](concepts.md#type). It writes down which type uses which today. It asks you before it forbids a [use](concepts.md#use) that the code already makes. It changes nothing outside `.lawcheck/`, except a CI job you ask for. It commits nothing unless you ask.

You can ask for more in the words you type with the command. `/lawcheck:setup what could be better here?` asks for advice as well. The agent then writes at most three boundaries or rules that the code does not hold today. Each one comes with its evidence: the files and uses that break it, as Lawcheck counts them. You can also name a target in your words, such as `/lawcheck:setup the domain should not use the database`. The agent then writes the law the code should reach, and the steps to get there. Both go to files beside the law, `.lawcheck/advice.md` and `.lawcheck/target.md`, and nothing in them is law until you say yes to one item or one step ([The setup skill](plugin.md#the-setup-skill)).

## If it goes wrong

- The agent gets the message that `lawcheck prime` did not run because `lawcheck was not found`. The plugin starts Lawcheck with the command of the `runner` setting, and it found no Lawcheck there. By default that command is `lawcheck` on your `PATH`. Install Lawcheck as [Install Lawcheck](#_1-install-lawcheck) says, then start a new session.
- The repository has no law. At the start of the session, the plugin gives the agent two lines. The first says that the folder has no `.lawcheck/law.yaml`. The second tells the agent to write no law you did not ask for, and to start the setup skill when you ask for one ([Let the agent write the first law](#_5-let-the-agent-write-the-first-law)).
- The agent said it was done, and the code breaks the law. The plugin checks no file. Set up the gate of [CI and git hooks](ci.md).

Next: [Lawcheck in Codex](codex-cli.md)
