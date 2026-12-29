---
name: setup
description: Writes the first Lawcheck law of this repository from the code as it is, or from your answers when there is none yet, and asks the user before it forbids a use the code already makes. Use it when the user asks for a Lawcheck law, or for Lawcheck to be set up in this repository; the user can also type /lawcheck:setup.
---

# Set up Lawcheck

## Start

Write no text to the user until you ask a question or give the final message. In Claude Code, every text between two tool calls is a message to the user, so put none there: no note on what you read, run or found.

Read what the user asked for, the words typed with the command and before it or the request that started this skill, and pick the row of "What the user asked for" below. Ask no question about which row.

Run `lawcheck docs agent-setup`. That page is the procedure. It comes with the Lawcheck that runs here, so it matches the commands.

- The shell finds no `lawcheck`: give the user the two ways to install it, and let the user choose and run one. `npm install --global lawcheck` puts one program on this machine, for every repository. `npm install --save-dev lawcheck` pins the version in this project's `package.json`, for the whole team and CI; give this way only when the project has a `package.json`, then run each `lawcheck` as `npx --no-install lawcheck`, and write `runner: npx` into `.lawcheck/config.yaml` after `lawcheck init`. End the turn. When the user says it is installed, go on with what the user first asked for. Never ask the user to type the command or the request again.
- Lawcheck answers that it has no topic `agent-setup`: the installed Lawcheck is older than this plugin. Tell the user to update it, with `npm install --global lawcheck@latest` for this machine or `npm install --save-dev lawcheck@latest` for this project, and stop.

Every message to the user follows the page's part "The words for the user". The page's steps 3 and 10 may ask the user questions. Such a message stops after the last question, with no next step. The final message carries the next step. Every reply after the user's last answer is the final message, whole, with all its labels: also after "no", "not now", "thanks" or "I'll think about it".

## What the user asked for

| The user | Do |
|---|---|
| types `/lawcheck:setup` alone, or asks for a law, with no law here | the page, all of it |
| asks for that in a repository with no code yet | the page, which sends you to `lawcheck docs new-project` |
| types `/lawcheck:setup` alone, or asks for a law, and a law is already here | say that the law stands and that `lawcheck prime` says how to change it, and stop |
| asks for advice on the architecture, a redesign, or a law that the code should reach | say in one sentence that this skill writes down the code as it is, and that the skill Drawing Board (https://github.com/krzysztofdudek/DrawingBoard) takes a redesign through architecture into the law; when the user asked for a first law too, do the page and put the sentence under **Next step** |

The user's words count in any language, and so do the words typed after the command.

The final message offers nothing more: no advice and no other run of the skill. The one exception is a rule left to a linter, as the page's step 11 says.

## In Claude Code

- Ask the user with the question tool, one decision per question, with the options and what each changes. The rules with findings share one question, with one answer per rule, and each broken written rule gets the three ways of the page's part "A boundary the code already breaks". Ask the question of step 3 alone, before `lawcheck init`. Send all the questions of step 10 in one call. When step 10 has more questions than the tool takes in one call, write them all in your message as one numbered list instead, and end the turn.
- **Who runs the check** is one more question of step 10, with the options: both, the hook alone, CI alone, neither.
- Where the question tool is missing, as in a session started with `claude -p`, a person still reads your message and answers in the next prompt. Ask the questions of step 3 or 10 in your message, put nothing after them, and end the turn. Never skip them because the session looks non-interactive: skip them only when the user said that no one will answer.
- Write a candidate, a rule you are trying and each probe with the shell, into the folder of the page's part "Measure a law that is not in force", never into the repository.
- Name a type by its id and say what its files do. Give who may use whom as sentences, never as YAML.
