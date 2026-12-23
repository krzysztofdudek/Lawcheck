# Let a coding agent write the first law

Your coding agent can write the first [law](concepts.md#law) of your repository. It asks you before it forbids a [use](concepts.md#use) that the code already makes. Tell your coding agent: "Run `lawcheck docs agent-setup` and follow it." With the plugin for [Claude Code](plugin.md#the-setup-skill) or [Copilot CLI](copilot-cli.md#_5-write-the-first-law), type `/lawcheck:setup` to start the setup skill. With the plugin for [Codex](codex-cli.md#_5-write-the-first-law), type `$lawcheck:setup`. The law the setup skill writes can forbid correct new code, or leave out a boundary that your project wrote down. Read each type, list and rule it writes before you commit `.lawcheck/`. The agent describes the folders of your repository as [types](concepts.md#type), and writes down which type uses which today. It changes nothing outside `.lawcheck/`, except a CI job you ask for. It commits nothing unless you ask. It ends with a law that `lawcheck check` passes, and with a count of the old code that breaks that law. To redesign the code, use [Drawing Board](https://github.com/krzysztofdudek/DrawingBoard), a skill that takes a change through design and architecture into the law.

The rest of this page is for the agent. Do the steps in order.

The outputs below come from a repository with five files:

- `src/api/orders.ts` imports `src/core/price.ts` and `src/db/orders.ts`;
- `src/api/refunds.ts` imports `src/core/price.ts`;
- `src/core/price.ts` imports nothing;
- `src/core/report.ts` imports `src/api/orders.ts`;
- `src/db/orders.ts` imports `src/core/price.ts`.

## 1. Before anything

Run `lawcheck --version` and `lawcheck prime`. When the shell finds no `lawcheck`, give the user the two ways to install it, and let the user choose and run one:

- `npm install --global lawcheck` puts one `lawcheck` program on this machine, for every repository.
- `npm install --save-dev lawcheck` pins the version in this project's `package.json`, for the whole team and CI. Offer it only when the project has a `package.json`. Then run each `lawcheck` of this page as `npx --no-install lawcheck`, and write the line `runner: npx` into `.lawcheck/config.yaml` after `lawcheck init` ([Settings](config.md#runner)).

Once the user says it is installed, go on with what the user asked for. Never ask the user to send the request again.

When `prime` prints how to work here, a law already governs this folder: do not start a second one. Tell the user that the law stands and that `lawcheck prime` says how to change it, and stop.

Change no file outside `.lawcheck/`, except for [a CI job the user asks for](#a-ci-job-the-user-asks-for). Commit and push nothing unless the user asks.

The shell commands of this page are for a POSIX shell, such as bash. On Windows, run them in Git Bash or WSL, not in PowerShell: PowerShell has no `mktemp`, and its `cp` is another command.

Each `lawcheck check --full` of this page is a deliberate audit of the whole code. It is no step for each later change, and no step of CI.

Try to ask in two messages: the one of step 3 and the one of step 10. One message may hold many numbered questions. This is advice: each further message makes the user wait and answer again, and a user who wants to go through the law rule by rule gets as many as that takes.

## 2. Read what is written down

Read the README, the instruction files for agents (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules`, `.github/copilot-instructions.md`), architecture documents and decision records.

Then read the settings of each linter, formatter and boundary tool the repository runs, such as `eslint.config.js`, `ruff.toml`, `.rubocop.yml`, `.editorconfig`, `dependency-cruiser`, the tags of `nx.json`, `import-linter`, ArchUnit tests, `deptrac`, `packwerk` or `go-arch-lint`. One search over `git ls-files` finds most of these files. Read each from the first line to the last. A search for a few words misses a rule about a call, a header or a name.

List each rule someone already wrote about which code may use which, or about what files must or must not do, with its file and line and its words quoted. These written rules are the only source of the questions of step 7 and the rules of step 8.

## 3. Choose the root

The root is the folder that holds `.lawcheck/`. The law judges only the files below it. Count the package manifests that git lists outside vendored folders: `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `composer.json`, `Gemfile`, and the project files of C#, Java and Kotlin. Ask the user before `lawcheck init` when they lie in more than one folder. Otherwise put the law at the top and ask nothing, also when all the code sits below one folder, such as `src/`.

The question gives the options that fit, with what each changes:

- **One law at the top.** One check covers every package. A `may_use` list can forbid a use between two packages.
- **One law in each package.** Each package has its own law and its own check, for packages with separate owners. No restriction crosses between packages. A check at the top of the repository stops with `not-initialized` ([A monorepo](monorepo.md)).
- **One law in one folder**, such as `backend/`. Lawcheck judges no file outside that folder.

After the answer, run `lawcheck init` in each folder the user chose, and do steps 4 to 11 for each law. When the user said that no one will answer, put one law at the top.

## 4. Describe the files as types

Run `lawcheck init`, then replace the whole text of `.lawcheck/law.yaml` with your types. The type `source` in the comment that `init` writes is an example, not a type of this repository.

- A type is a unit of the code: a package, a project, an app or a layer, such as `src/api/`, with every file below its folder. Take the names from the folders, the README and the instruction files, never from a textbook. A pattern's name, such as "hexagonal" or "clean architecture", is no reason for a type.
- The units are the types at the top of `types`. Write no parent type: no type over most of the code, such as one named backend, app, server or after the main package, and no type that only groups other types.
- Split a unit by its subfolders only where a written rule of step 2 names them: a rule between two of them, such as "`pricing` never uses `screens`", or a rule with an exception, such as "only `import/` may use the old client". Then each folder the rule names is a type of its own, in each package that has it, and the rest of the package is one more type. Without such a rule, never split: each part would get its own copy of today's uses, and correct new code would fail.
- A folder of tests is a unit of its own: each folder named `tests/`, `test/`, `__tests__/` or `spec/`, at the top or inside a package. All of them go into one type, named tests, with `paths` such as `["tests/**", "**/tests/**"]`. Each other type leaves them out with a pattern such as `"!**/tests/**"`.
- A test file beside the code, such as `src/db/orders_test.go` or `src/db/orders.spec.ts` in the folder `src/db/`, stays in the type of that folder.
- Never make a type of files from several folders, other than the tests, such as every `__init__.py` or every helper. Never put folders of different jobs into one type, such as the controllers with the database code.
- Write `paths` by folder, such as `tools/**`, never by the ending of one language, such as `tools/**/*.rb`. Lawcheck reads stylesheets, pages and shell scripts too, so a folder of shell scripts alone, such as `deploy/`, is a unit like any other.
- A folder of files in no language Lawcheck reads, such as images, data or notes, gets no type. When code imports some of them, one type, named assets, takes those files, with no list.
- Give a type of scripts with no ending in their names a [`language`](law.md#language), such as `language: python`. A file that ends in `.sh` needs none.
- Give each type one `about` sentence that says what its files do. Read two or three of its files first, so the sentence is true of them.
- Decide yourself for generated code, vendored code and build scripts.
- Generated or vendored code inside a code folder, that no typed code uses, goes under `ignored`, so no type takes it. Name each pattern of `ignored` to the user ([The law file](law.md#ignored)). `ignored` holds nothing else.
- Generated or vendored code that typed code uses gets a type of its own, with no `may_use` list, and never a place under `ignored`. Search the typed code for imports of each generated or vendored folder before you decide.
- Write the type `law-code` at once, as in the example of step 5, also when the law has no rule yet. It takes the rule files of the law, and gets no list.
- Put the code files under `required`, by folder and extension, such as `src/**/*.ts`. A code file there that no type takes is then `untyped-file` ([The law file](law.md#required)). The law starts with no `untyped-file` finding. So leave out of `required` an image or a JSON file that no type takes, and a folder whose type names single files.

The `types` line of `lawcheck doctor` counts the code files that have a type. Read it in every run, and try to reach nine in ten ([Languages and uses](languages.md)). This is advice too: no list and no rule judges a file without a type. Use units to get there, never a parent or a type that takes everything.

To name the files without a type, measure the law with `required: ["**", "!.lawcheck/**"]` in the candidate, as [Measure a law that is not in force](#measure-a-law-that-is-not-in-force) says. Never run `lawcheck explain` on one file after another. The list leaves out `.lawcheck/`, binary files and files under `ignored`, which `lawcheck explain .` counts as files with no type.

## 5. Measure the uses between types

Do this step in every run: the table is the evidence for steps 6 and 7. The candidate is the law of step 4, with a `may_use` list on every type but `law-code` that names only the type itself. Measure it as [Measure a law that is not in force](#measure-a-law-that-is-not-in-force) says.

The candidate for the example repository:

```yaml
lawcheck: 0.1.0

required: ["src/**"]

types:
  api:
    about: The HTTP handlers.
    paths: ["src/api/**"]
    may_use: [api]
  core:
    about: Prices and reports, with no input or output.
    paths: ["src/core/**"]
    may_use: [core]
  db:
    about: The database access.
    paths: ["src/db/**"]
    may_use: [db]
  law-code:
    about: The rules of this law and their helpers.
    paths: [".lawcheck/rules/**"]
```

Its table:

```output
api -> core  2 files  2 uses
  src/api/orders.ts:1
  src/api/refunds.ts:1
api -> db  1 file  1 use
  src/api/orders.ts:2
core -> api  1 file  1 use
  src/core/report.ts:1
db -> core  1 file  1 use
  src/db/orders.ts:1
unresolved uses: none
```

## 6. Write the lists that hold today

Give each type but `law-code` a `may_use` list that names the type itself and every type that its rows of the table reach, and no other type. This law forbids every use between types that the code does not make today. Keep a row that a written rule forbids: its question of step 7 decides it. Write the law into `.lawcheck/law.yaml`. Then `lawcheck check --full --base HEAD` lists no `forbidden-use`.

- A row to `no type:` names a file that a type of this law uses and that no type takes. Give that file a type in step 4. A list can never allow a file without a type.
- A type whose list would name every other type, such as the entry point that wires the program, keeps no list.
- A parent type with no list restricts no file that only the parent takes: a new file in its folder, outside the folders of its subtypes, passes unchecked, even when the subtypes have lists.
- A type in a language with no reader keeps no list: Lawcheck cannot read its uses (`uses-not-read`).

The law for the example repository:

```yaml
lawcheck: 0.1.0

required: ["src/**"]

types:
  api:
    about: The HTTP handlers.
    paths: ["src/api/**"]
    may_use: [api, core, db]
  core:
    about: Prices and reports, with no input or output.
    paths: ["src/core/**"]
    may_use: [core, api]
  db:
    about: The database access.
    paths: ["src/db/**"]
    may_use: [db, core]
  law-code:
    about: The rules of this law and their helpers.
    paths: [".lawcheck/rules/**"]
```

## 7. Find the written rules the code breaks

A row of the table that a rule of step 2 forbids shows a written rule that the code breaks. Each broken rule is one question of step 10, with all its rows, and you leave none out. The user decides whether the code keeps that use, not you. Take the rule's file, line and words, and the files and lines of its rows.

When both sides of a written rule lie in one type, the table cannot show a breach. Split that type as step 4 says, and measure again. Never tell the user that the law cannot hold a written rule before you did this.

A use that the rule's own exception allows breaks nothing: ask only about the other uses. Ask nothing about a use that no written rule forbids, such as a cycle, or a use that few files make. Such a use stays in its list.

## 8. Write the rules

Write a [script rule](script-rules.md) only for a rule of step 2 that a script can judge, such as "no `console.log` in the core". No quote, no rule. A habit that every file keeps, a folder layout or a test layout is no written rule, and a correct new change breaks a rule made from it. A written rule counts whether or not the code keeps it today, and its findings go to the question of step 10.

Before that, look whether the law holds the written rule already. A script that repeats a list takes time in each check and finds nothing more. Two kinds need no script:

- "Never import from the copies in `.repos/`": while no type takes that folder, each use of it by a type with a list is a `forbidden-use`.
- "The server never uses the client's code": the lists hold it when the two are types.

To be sure, break the written rule in a probe, as [Prove each restriction bites](#prove-each-restriction-bites) says. When a finding appears, write no script.

A rule that a linter of the repository already enforces gets no script either.

Write the rule as `<id>.mjs` in the folder of the measurement, and try it there:

- A rule about code, such as a call, an import or a construct, reads the file's syntax tree with `await file.tree()` ([Script rules](script-rules.md#the-syntax-tree)). Before you write a rule that reads the syntax tree, run `lawcheck explain <path> --tree` on a real file of that language, and write the rule from the node types and fields it prints, since they differ between languages.
- A rule about packages or modules from outside reads the imports ([an example](write-a-script-rule.md#_15-list-the-outside-modules-a-file-may-use)). `may_use` cannot name them.
- A rule such as "the file `LICENSE` must exist" or "these two lists agree" is about the whole project ([an example](write-a-script-rule.md#_14-write-a-rule-about-the-whole-project)). Try it with `--project` in place of `--types`. Its entry in the law holds `scope: project`, and no type lists it.
- A rule about text, such as a header or a licence line, may read `file.lines`.
- A file in a language with no reader has no tree, so a rule about code reports nothing there.

This rule finds a call of `console` in the files it judges, and not the word in a comment:

```js
export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const findings = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const callee = node.type === 'call_expression' ? node.children.find((child) => child.field === 'function') : undefined;
    const name = callee === undefined ? '' : file.text.slice(callee.start, callee.end);
    if (name.startsWith('console.')) findings.push({ line: node.line, message: `writes to the terminal with ${name}` });
    stack.push(...node.children);
  }
  return findings;
}
```

Count its findings with `--rule-file`, on every type the written rule names. When the rule imports a helper, put that into `$KEEP/candidate/rules/lib/` and add `--law "$KEEP/candidate"`. In the example repository, `src/core/price.ts` names `console.log` in a comment, and `src/core/report.ts` calls it on line 4:

```text
$ lawcheck try --rule-file "$KEEP/no-console.mjs" --types core
```

```output
src/core/report.ts:4  error[no-console]  writes to the terminal with console.log
```

Then decide by the count:

- zero findings: write the rule into the law, enforced;
- findings: the rule waits for the user. Every rule with findings goes into one question of step 10. For each rule, given with its count of findings, the user picks one answer: enforce it, so what it finds in old code is [debt](concepts.md#debt) and a new finding fails the change; make it `status: advisory`, so a new finding is a warning too; or leave it out. You can recommend the first. Only a rule that reads files itself, such as one that imports `node:fs`, also fails a change on old findings. A rule about the whole project has no debt: enforced, it fails every check until the project keeps it. When it has a finding, offer advisory, or leaving it out.

In the law, a rule has its file in `.lawcheck/rules/<id>.mjs` and an entry with a `why` under `rules`. The `why` gives the reason that the text gives: what the rule protects, or what breaks without it. Put the rule's id in the `rules` of every type whose files it judges.

Add a [reviewer rule](reviewer-rules.md) only when the user asks for one and names the reviewer. Each file it judges costs one model call.

## 9. Prove each restriction bites

Do what [Prove each restriction bites](#prove-each-restriction-bites) says, for each list and each rule of the law.

## 10. Explain, and ask

Write one message, as [The words for the user](#the-words-for-the-user) says. Give the parts **The law** and **Debt** of the final message of step 11. Then give the open decisions of steps 7 and 8, numbered, as the last part. Each question gives its options, what each option changes, and the one you recommend. A boundary question offers the three ways of [A boundary the code already breaks](#a-boundary-the-code-already-breaks), never only yes or no.

Put no next step and no offer after the questions. End your turn, and wait for the answers. A session started with a prompt, such as `claude -p`, has a person too, who answers in the next prompt.

An answer decides the questions it speaks about. When the user leaves a question out, or says "I don't mind", take the option you recommended, and list it under **I decided**, never under **You decided**. When one sentence answers several questions, and you recommended another option for one of them, keep to the user's words, and say under **You decided** what that changes for the one. Apply each answer as [A boundary the code already breaks](#a-boundary-the-code-already-breaks) says. Prove each new restriction as in step 9. With no question from steps 7 and 8, go to step 11. When the user said that no one will answer, add only what holds with zero findings, and list each question in the final message.

## 11. Finish

Check that all four hold:

- `lawcheck check --full --base HEAD` exits 0;
- `lawcheck doctor` exits 0;
- `git status --short` lists files under `.lawcheck/` and nothing else, apart from the files that the user's install of Lawcheck changed;
- the temporary folder of the measurement is deleted, with `rm -r` and its path.

End with one final message that stands on its own. Start it with the label **The law**, with no sentence before it. It has the parts below, under these labels. Write each part out, even when an earlier message said it.

1. **The law**: open with "The law is the file `.lawcheck/law.yaml`. It says which folders of the code may use which." Then the count of types and rules, copied from the `law` line of `lawcheck doctor`, each type with what its files do and their count, who may use whom in sentences, such as "the database code may use the core and nothing else", and each rule with its reason and the file and line it comes from.
2. **Debt**: open with "Debt is old code that breaks the law. It fails no check. A new breach does, also in the same file." Then copy the counts of the line `debt (not from this change):` that the last `lawcheck check --full --base HEAD` printed. That line counts every finding of the law, never those of one boundary.
3. **You decided**: each answer of the user, or "nothing".
4. **I decided**: each choice you took alone, such as the root, generated code or a type with no list.
5. **Not checked**: the unresolved uses per language, the languages with no reader, each code file with no type by name, the other files with no type as a count for each folder, the types with no list, the types that no test file proved, and each written rule that a linter of the repository enforces, with the file that enforces it.
6. **Next step**: commit `.lawcheck/` in a change of its own.

Every reply after the user's last answer is this final message, whole, from **The law** on. That holds after an answer to a question, and after "no", "not now", "thanks" or "I'll think about it".

Do not call the code or the law good or safe. Say what the check holds.

## The words for the user

The user reads two kinds of message from you: the questions of steps 3 and 10, and the final message. Write nothing else: no note on what you read, run, measured or found, and no line before a question. In Claude Code, every text between two tool calls reaches the user as a message, so put no text between tool calls.

Each message is read alone. When a message uses one of these words, explain it in that message, in the sentence where it first appears:

- the law: the file `.lawcheck/law.yaml`, which says which folders of the code may use which;
- a type: a group of files of the law, most often one folder;
- a use: an import, or another reference from one file to another;
- debt: old code that breaks the law, which fails no check, while a new breach does;
- a script rule: a small program in `.lawcheck/rules/` that checks each file for one thing.

Never write "probe", "candidate" or `lawcheck doctor` to the user, and write "CI" only when the user asked for a CI job. Write "a test file that breaks the rule" and "a draft of the law". Each sentence holds one idea and names one concrete thing: a number, a file, a command or a type. Write no sentence that only acknowledges, only says what comes next, or only reassures, such as a lone "ok" or "you can commit it yourself".

## Measure a law that is not in force

A candidate is a law whose findings you count without keeping it. It lies in a folder of its own, outside the repository, and `--law` judges the code by it ([A law from a folder](change.md#a-law-from-a-folder)). The law in force stays as it is, so never copy a candidate over `.lawcheck/law.yaml`.

1. Make a folder in the system's temporary directory with `mktemp -d`, and note the path it prints. Each shell command may start a new shell, so write that path into each command that needs it, as `KEEP=<path>`. Do the same with `ROOT`, the full path of the folder that holds `.lawcheck/`.
2. Save the script below in that folder as `uses.mjs`, once.
3. Write the candidate into that folder as `candidate/law.yaml`. When it has rules, put their files into `candidate/rules/`.
4. Run the command below. It counts the uses that the candidate forbids.

```js
let text = '';
for await (const chunk of process.stdin) text += chunk;
const report = JSON.parse(text);
if (report.schema !== 'lawcheck-check/0') {
  for (const error of report.errors ?? []) console.log(`${error.code}  ${error.file ?? ''}:${error.line ?? ''}  ${error.message}`);
  process.exit(2);
}
const rows = new Map();
for (const finding of report.findings) {
  if (finding.code === 'uses-not-read') console.log(`not read: ${finding.message}`);
  if (finding.code === 'untyped-file') console.log(`without a type: ${finding.file}`);
  if (finding.code !== 'forbidden-use') continue;
  const untyped = /may not use (.+), which has no type;/.exec(finding.message);
  const typed = /may not use (\S+) \(/.exec(finding.message);
  const to = untyped ? `no type: ${untyped[1]}` : typed ? typed[1] : 'several types';
  const key = `${finding.type} -> ${to}`;
  const row = rows.get(key) ?? { files: new Set(), uses: [] };
  row.files.add(finding.file);
  row.uses.push(`${finding.file}:${finding.line}`);
  rows.set(key, row);
}
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
for (const [key, row] of [...rows].sort(([a], [b]) => (a < b ? -1 : 1))) {
  console.log(`${key}  ${count(row.files.size, 'file')}  ${count(row.uses.length, 'use')}`);
  if (row.files.size <= 3) for (const use of row.uses) console.log(`  ${use}`);
}
const unresolved = {};
for (const use of report.unresolved) {
  const kind = use.file.includes('.') ? use.file.slice(use.file.lastIndexOf('.')) : use.file;
  unresolved[kind] = (unresolved[kind] ?? 0) + 1;
}
const kinds = Object.entries(unresolved).map(([kind, n]) => `${kind} ${n}`).join(', ');
console.log(`unresolved uses: ${kinds === '' ? 'none' : kinds}`);
```

```text
$ cd "$ROOT" && lawcheck check --full --base HEAD --law "$KEEP/candidate" --json | node "$KEEP/uses.mjs"
```

Each row names the type of the file, the type it uses, and the count of files and uses. A row with three files or fewer lists each use by file and line. A use of a file with no type shows as `no type:` and the file. A line `not read:` names a type whose files Lawcheck cannot read for uses. A line `without a type:` names a file that `required` matches and no type takes.

Lines that start with an error code mean the candidate is no valid law: fix the candidate. Keep the folder until step 11.

## A boundary the code already breaks

A `may_use` list has no advisory status. A new use that a list forbids is an error in the change that brings it. The uses the code already makes are debt, and they fail no check. So for each use the user may want to forbid, give three ways, and let the user choose:

- **Keep it allowed.** The list keeps the type it uses, as the code does today. Nothing fails. Nothing stops a new use of the same kind, either.
- **Forbid it now.** Take the type off the list. The files that use it become debt: `lawcheck check --full` lists them. The old uses stay until someone removes them, also when a change edits those files. Give the count of those files. This way fits a written rule, however many files break it: it stops new uses from the first day and fails no old one.
- **Make the exception visible.** Give the files that break the boundary a subtype of their own, with their paths written out. The subtype's `may_use` list still allows the use, so these files may also add new ones, and none shows as debt. Its `about` says that files leave this type and none join it. The rest of the type gets the boundary right away. `lawcheck explain --type <id>` shows how many files are still in the exception. This way fits files that are meant to keep the use.

## Prove each restriction bites

Prove each restriction in a copy of the repository in the folder of the measurement, never in the user's files. Make the copy once, with `git clone --quiet "$(git rev-parse --show-toplevel)" "$KEEP/copy"`. For a root below the top of the repository, work in the same folder of the copy.

For each type with a `may_use` list, write one probe file into the copy, in that type's folder, that uses one type its list does not name. For each rule, write one file there that breaks it. For a rule about the whole project, break the copy instead, such as by deleting `LICENSE` there, and run `lawcheck try <id> --law "$ROOT/.lawcheck"` in it: a check of named files does not run such a rule. Then check each other probe in the copy, by the law of the repository:

```text
$ cd "$KEEP/copy" && lawcheck check src/db/lawcheck-probe.ts --law "$ROOT/.lawcheck"
```

```output
src/db/lawcheck-probe.ts:1  error[forbidden-use]  db may not use api (src/api/orders.ts); its may_use is [db, core]
  why:  a type's may_use names every type its files may use

next: fix src/db/lawcheck-probe.ts:1
```

A probe proves its restriction when its finding appears, with the code or the rule you expect. For a list and for an enforced rule the check then exits 1. For a rule with `status: advisory` the finding is a warning and the check exits 0, and the finding is the proof. A probe with no finding shows a list or a rule that does not hold what you meant. Fix the law, then try again. With Lawcheck installed through `npx`, run it in the copy by the full path of `node_modules/.bin/lawcheck` in the repository. Two kinds of type get no probe: a type whose paths take no new file, such as a type of one named file, and a type whose list names every type it could use.

## A CI job the user asks for

Write no CI job unless the user asks for one. When they do, write it after step 11. Run `lawcheck docs ci` before you write it. Then ask the user which law judges a change in CI: the change's own law, the law of the base, or both. Say what each choice catches and misses, as its part [The law that judges a change](ci.md#the-law-that-judges-a-change) says. The choice is the user's, so take none by default. Then write the job of that page with the lines for their choice.

## Never

- Edit the code, or add a waiver.
- Move a file into `ignored`, or out of its type, to avoid a finding. The exception subtype that the user chose in step 10 is not "out of its type": it is a subtype, and the rules of its parent still bind its files.
- Bind a rule to fewer types than the written rule names, to avoid a finding. That hides debt the user should see.
- Write `.lawcheck/config.yaml` unasked, except for the line `runner: npx` when the user installs Lawcheck into the project ([Before anything](#_1-before-anything)).
- Invent a type, a boundary or a rule that the folders, the documents or the user do not give.
- Write into `law.yaml` or `.lawcheck/rules/` anything the user has not said yes to, apart from what holds today with zero findings and what the user left to you in step 10.

## If it goes wrong

- The measurement prints `type-overlap`: two types of one level take the same file. Narrow one of them with a `!` pattern ([Types for an existing project](types-for-a-project.md)).
- The table lacks a row you expected: the uses are unresolved, or the files are in a language with no reader. The last line of the table and the `not read:` lines say which.
- `lawcheck doctor` notes no base: the repository has no `origin/HEAD`. Use `--base HEAD` as this page does, and tell the user that CI needs a base ([CI and git hooks](ci.md)).

Next: [Lawcheck in Claude Code](claude-code.md)
