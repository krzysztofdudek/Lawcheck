# Set up Lawcheck before there is code

This page is for the coding agent that writes the first [law](concepts.md#law). Follow it when git lists no file of a language Lawcheck [reads](languages.md), outside `ignored` and tests: there is nothing to measure, so the law comes from what is written and what the user says. A few files from a generator, such as the output of `npm create vite`, are code: then follow [the setup page](agent-setup.md), and ask question 4 below too when no written rule turns up and there are fewer than about ten code files. Say nothing to the user about which page you follow.

Steps 1 to 3 of [the setup page](agent-setup.md) come first, and its parts "The words for the user" and "Never" hold here. This page stands for its steps 4 to 9. When there is no git repository, `lawcheck init` refuses: ask whether to run `git init`.

## 1. Ask once

Read the README, a plan and the request itself. Then send one message. Where a text already answers a question, ask for a yes instead. In your own words and the user's language:

> There is no code here yet, so I will write a small law that grows with the code. The law is the file `.lawcheck/law.yaml`. It says which folders of the code may use which.
>
> 1. What is this application, and who uses it? One or two sentences are enough.
> 2. In what is it written, and in which folder will the code lie? I suggest TypeScript in `src/`.
> 3. Which parts do you already know it has? For example: screens, rules of the game, saving.
> 4. What must never mix? For example: "the rules of the game never use the screens, so I can test them alone". One or two are enough. "I don't know yet" is a good answer.

When the user names a language whose uses Lawcheck cannot read, say in that question that no boundary can hold there.

## 2. Write a small law

Run `lawcheck init`, then write the law:

- one type for each part the user named, about five at most, and leave out a part the user is unsure of;
- `required` over the source folder, so that each new file needs a type;
- a `may_use` list on each type: itself, and what the answers say it needs. Leave a pair the user said nothing about out of the lists, and name it under **I decided**;
- the type `law-code`;
- no [script rule](concepts.md#script-rule) and no [reviewer rule](concepts.md#reviewer-rule), unless the user asks for one now. Note each rule the user states under **Not checked**: "I will write this rule when the first file it speaks about is there";
- no type for tests, tools or settings until such a file exists.

For a small game, the whole law is:

```yaml
lawcheck: 0.1.0

required: ["src/**"]

types:
  screens:
    about: What the player sees and touches.
    paths: ["src/screens/**"]
    may_use: [screens, rules, saving]
  rules:
    about: The rules of the game, with no screen and no disk.
    paths: ["src/rules/**"]
    may_use: [rules]
  saving:
    about: Reads and writes the saved game.
    paths: ["src/saving/**"]
    may_use: [saving, rules]
  law-code:
    about: The rules of this law and their helpers.
    paths: [".lawcheck/rules/**"]
```

When the user answers "I don't know" to everything, write `required` and one type for the source folder, and say that no boundary holds yet. When the user describes a whole architecture, take the boundaries between the parts, and say that [Drawing Board](https://github.com/krzysztofdudek/DrawingBoard) carries a design into a law.

The repository may have no commit, so use `lawcheck check --full` with no `--base`:

```text
$ lawcheck check --full
```

## 3. Prove it

Make a folder outside the repository with `mktemp -d`, run `git init` in it, and copy the folder `.lawcheck/` into it. For each boundary, write there one file that breaks it, one right file beside it, and the files they use. Write one file in a folder under the source folder that no type takes. Then check each:

```text
$ lawcheck check src/rules/breaks.ts
```

The breaking file gives `forbidden-use`, the right one passes, and the file of no type gives `untyped-file`. Fix the law when one does not. Then delete the folder. Nothing of it stays in the project.

## 4. Finish

Send the final message of [the setup page](agent-setup.md#_11-finish) with this in place of **Debt**:

> **How it grows**: a new file under `src/` that fits no type stops the check. The agent then adds a type for it, and asks you only when the new part should use, or be used by, something the law keeps apart.

End it with **Who runs the check**, as [the question of a setup](guard.md#the-question-of-a-setup) words it, and act on the answer as step 11 says.

An agent that adds a type later takes it from the file that is there, never from a plan. Once a few files of a kind exist, it looks whether a written rule waits for them.

Next: [Run the check by itself](guard.md)
