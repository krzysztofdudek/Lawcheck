# Write a script rule

You end with a [script rule](concepts.md#script-rule) that finds the calls of `fetch()` outside the api layer. The rule uses a helper module, and other rules can import that module too. At first, each finding of the rule is an error. A later step makes it a warning.

The outputs below come from a repository with three files under `src/`:

- `src/api/orders.ts` calls `fetch()`;
- the second line of `src/core/price.ts` calls `fetch()` too;
- `src/core/tax.ts` makes no such call.

Three more files come in steps 13, 15 and 16.

The law gives `src/**/*.ts` the type `source`. Its subtypes are `api` for `src/api/` and `core` for `src/core/` ([Types for an existing project](types-for-a-project.md)).

## 1. Add the rule to the law

Give the rule an entry under `rules`, with its `why`. List the rule on the type whose files it judges:

```yaml
lawcheck: 0.1.0

rules:
  no-fetch:
    why: Only the api layer talks to the network.

types:
  source:
    about: Everything that ships.
    paths: ["src/**/*.ts"]
    types:
      api:
        about: The HTTP handlers.
        paths: ["src/api/**"]
      core:
        about: The business logic.
        paths: ["src/core/**"]
        rules: [no-fetch]
```

## 2. Write a helper the rules share

Lawcheck reads no file below `.lawcheck/rules/lib/` as a rule. Every rule may import a file from that folder. Write `.lawcheck/rules/lib/lines.mjs`:

```js
export function linesMatching(files, pattern, message) {
  const findings = [];
  for (const file of files) {
    file.lines.forEach((text, index) => {
      if (pattern.test(text)) findings.push({ line: index + 1, message });
    });
  }
  return findings;
}
```

## 3. Write the rule

The name of a rule file is the id of its rule, so the file of this rule is `.lawcheck/rules/no-fetch.mjs`. The file exports a function `check`. Lawcheck calls `check` with the files that the rule judges. `check` returns a list of [findings](concepts.md#finding):

```js
import { linesMatching } from './lib/lines.mjs';

export function check({ files }) {
  return linesMatching(files, /\bfetch\(/, 'calls fetch outside the api layer');
}
```

A second rule imports `./lib/lines.mjs` in the same way. [Script rules](script-rules.md) says what `check` receives and what a finding holds.

A rule can read the file's [syntax tree](script-rules.md#the-syntax-tree) in place of its lines. The tree shows the code as the grammar of its language reads it, such as calls, names and comments. Before you write a rule that reads the tree, run `lawcheck explain <path> --tree` on a file of the rule's language. The command prints the node types and fields of that language's grammar. They differ between languages.

Write a message that says how to fix the finding, since it is what the reader acts on. Where a rule can name the one good shape, let it demand that shape: a list of bad ones misses the next. A rule that needs a second file takes `scope: project` ([A rule about the whole project](#_14-write-a-rule-about-the-whole-project)).

## 4. See the files the rule binds

A rule [binds](concepts.md#rule) the files of the types that list it.

```text
$ lawcheck explain --rule no-fetch
```

```output
rule no-fetch  script  enforced
  why:  Only the api layer talks to the network.
  file:  .lawcheck/rules/no-fetch.mjs
  on types:  core
  binds:  2 files
    src/core/price.ts
    src/core/tax.ts
```

## 5. Try the rule

To try a rule before the law holds it, name its file with [`--rule-file`](commands.md#rule-file-file), such as `lawcheck try --rule-file drafts/no-fetch.mjs --types core`. To try it together with a changed law, add `--law <folder>` ([A law from a folder](change.md#a-law-from-a-folder)). Without a path, `lawcheck try` runs a script rule on every file it binds: here, the two files of `core`. A rule that no type lists binds no file. `try` then needs a path. Without one, it stops with the error [`usage`](codes.md#usage) before it runs the rule. `no-fetch` binds two files, so run `try` without a path:

```text
$ lawcheck try no-fetch
```

```output
lawcheck: try no-fetch (script rule, enforced)  1 finding in 1 of 2 files

src/core/price.ts:2  error[no-fetch]  calls fetch outside the api layer
  why:  Only the api layer talks to the network.
```

`src/api/orders.ts` calls `fetch()` too. It gets no finding, since `api` does not list the rule.

The id of the rule is the name of the file without `.mjs`. It loads as if it lay in `.lawcheck/rules/`, so an import of `./lib/tree.mjs` finds that helper, and no other rule file is read. When the law has an entry of that id, its `why` and `status` come from there. When it has none, a finding is an error and no `why:` line is printed. With `--law <folder>`, the law and `lib/` are those of the folder. A rule file that is a symbolic link is refused.

## 6. Check the code

```text
$ lawcheck check src
```

```output
lawcheck: FAIL  1 error in 3 named files

src/core/price.ts:2  error[no-fetch]  calls fetch outside the api layer
  why:  Only the api layer talks to the network.

next: fix src/core/price.ts:2
```

The finding of an enforced rule is an error. `check` exits 1.

## 7. Make the rule advisory

Give the rule `status: advisory` in its entry:

```yaml
rules:
  no-fetch:
    why: Only the api layer talks to the network.
    status: advisory
```

## 8. Check the code again

```text
$ lawcheck check src
```

```output
lawcheck: PASS  1 warning in 3 named files

src/core/price.ts:2  warning[no-fetch]  calls fetch outside the api layer
  why:  Only the api layer talks to the network.
```

The findings of an advisory rule are warnings. `check` exits 0. Without the `status` line, the rule is enforced again.

## 9. Put a typo in the helper

To see a broken rule, write `line` in place of `lines` in the fourth line of `.lawcheck/rules/lib/lines.mjs`:

```js
    file.line.forEach((text, index) => {
```

## 10. Try the broken rule

```text
$ lawcheck try no-fetch
```

```output
lawcheck: ERROR  1 error

.lawcheck/rules/no-fetch.mjs  error[rule-crashed]  throws on src/core/price.ts: Cannot read properties of undefined (reading 'forEach')
  why:  a broken rule says nothing about the code

next: fix .lawcheck/rules/no-fetch.mjs, then run lawcheck try again
```

The error names the file of the rule, though the line that throws is in the helper. Its message names `src/core/price.ts` and the error that the rule threw. `try` and `check` exit 2, because a broken rule says nothing about the code ([rule-crashed](codes.md#rule-crashed)).

## 11. Fix the helper

Write `lines` again:

```js
    file.lines.forEach((text, index) => {
```

## 12. Try the rule again

```text
$ lawcheck try no-fetch
```

```output
lawcheck: try no-fetch (script rule, advisory)  1 finding in 1 of 2 files

src/core/price.ts:2  warning[no-fetch]  calls fetch outside the api layer
  why:  Only the api layer talks to the network.
```

`try` exits 1 on a finding, an advisory one included.

## 13. Read the syntax tree

Before you write a rule that reads the syntax tree, run `lawcheck explain <path> --tree` on a real file of the rule's language, and write the rule from the node types and fields it prints, since they differ between languages. A rule that guesses a node type finds nothing.

The rule of step 3 reads lines, so it also reports `fetch(` in a comment or a string. Add `src/core/cart.ts`, whose first line is a comment:

```ts
// Orders reach the network through fetch() in src/api, never here.
export async function total() {
  return (await fetch('/cart')).json();
}
```

The rule of step 3 reports line 1 and line 3 of this file. Write `.lawcheck/rules/no-fetch.mjs` again. This time it reads the [syntax tree](script-rules.md#the-syntax-tree) of the file and reports only a call whose function is `fetch`:

```js
export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const findings = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const callee = node.type === 'call_expression' ? node.children.find((child) => child.field === 'function') : undefined;
    if (callee && file.text.slice(callee.start, callee.end) === 'fetch') findings.push({ line: node.line, message: 'calls fetch outside the api layer' });
    stack.push(...node.children);
  }
  return findings;
}
```

The rule never reports the text of a comment, because a comment is a node of type `comment`. A file with no tree, such as a file in a language Lawcheck does not read, gets no finding. The rule no longer imports `./lib/lines.mjs`. Other rules can still import that helper.

```text
$ lawcheck try no-fetch
```

```output
lawcheck: try no-fetch (script rule, advisory)  2 findings in 2 of 3 files

src/core/cart.ts:3  warning[no-fetch]  calls fetch outside the api layer
  why:  Only the api layer talks to the network.
src/core/price.ts:2  warning[no-fetch]  calls fetch outside the api layer
```

The finding in `src/core/cart.ts` is on line 3, the call. Line 1, the comment, has none.

## 14. Write a rule about the whole project

Some requirements are about no single file: a file must exist, or two lists must agree. A rule with `scope: project` gets every file of the repository in one call. Lawcheck runs it once in each check, whatever the change touches.

This law belongs to another repository. Its release script reads `LICENSE` and `docs/index.md`, and `docs/topics.json` lists the pages of `docs/`:

```yaml
lawcheck: 0.2.0

rules:
  key-files:
    why: The release script reads these files.
    scope: project
types:
  docs:
    paths: ["docs/**"]
```

No type lists such a rule. Write `.lawcheck/rules/key-files.mjs`:

```js
export async function check({ files }) {
  const paths = new Set(files.map((file) => file.path));
  const findings = ['LICENSE', 'docs/index.md'].filter((path) => !paths.has(path)).map((path) => ({ message: `${path} is missing` }));
  const topics = files.find((file) => file.path === 'docs/topics.json');
  if (topics === undefined) return findings;
  const { text } = await topics.read();
  for (const name of JSON.parse(text)) {
    if (!paths.has(`docs/${name}.md`)) findings.push({ file: topics.path, message: `names ${name}, and docs/${name}.md is not there` });
  }
  return findings;
}
```

A change deletes `docs/index.md` and replaces the list with `["upgrade"]`:

```text
$ lawcheck check --base main
```

```output
lawcheck: FAIL  2 changed files (against main), 2 errors about the whole project
note: key-files judges the whole project, so what breaks it may be older than this change

.lawcheck/law.yaml:4  error[key-files]  docs/index.md is missing
  why:  The release script reads these files.
docs/topics.json  error[key-files]  names upgrade, and docs/upgrade.md is not there

next: make the project keep the rule key-files: docs/index.md is missing
```

A finding with no file stands at the line of the rule in the law. The law is right there, so change the project and not the law.

### What the rule gets and returns

`files` holds every regular file on disk that git lists below the root. It also holds binary files, files with no type and files under `ignored` of the law. It leaves out links, the files of a submodule and files that a sparse checkout does not write to disk. There is no text in it, so a rule that looks at paths alone costs little in a large repository. Each file has these keys:

| Key | Value |
|---|---|
| `path` | the path from the root |
| `type` | the id of its type, or null |
| `is(typeId)` | true when the file has that type or one below it |
| `read()` | a promise of `{ text, lines, absent }`; for a binary file, `text` and `lines` are null and `absent` is `binary` |
| `tree()`, `uses()` | a promise of the file's tree and of its uses, as in [Script rules](script-rules.md#the-syntax-tree) |

`repo.filesOf(typeId)` is there as in every script rule. A finding has a `message`, and may have an `amount`. It may name a `file` of the list, and a `line` of that file. A file that git does not list, or a line the file does not have, is [`rule-crashed`](codes.md#rule-crashed).

Lawcheck reads one file at a time, sends it to the rule and lets it go, also when the rule asks for all of them at once. What the rule keeps of the texts stays in the memory of the rule's own process, so keep only what you compare. A second `read()` of a file reads it again. The [limits](config.md#limits) of a run hold here too: a file that needs more memory than the run may hold ends the check with exit 2, also when `ignored` names it. So read only the files you need. When a rule asks for a file over 1 MiB, the other rules about the whole project stop and run again after it. You then see what they print twice. To read many files, ask for some at once: together they take less time than the same reads one after another. The one call has 120 seconds, and the time that Lawcheck takes to read does not count. The time that your rule takes to receive a text does.

### When it blocks

An enforced rule about the whole project blocks every check until the project keeps it, whoever broke it. Its findings are never [debt](concepts.md#debt). A note then says that what breaks the rule may be older than the change, also when the finding is in a file you changed. Start with `status: advisory` where the project does not keep the rule yet.

A check of named files does not run such a rule, and a note says so. A [waiver](waivers.md) covers a finding with a file and a line, also in a file outside the change. The file needs a type: Lawcheck reads no waiver in a file that no type takes.

`lawcheck try key-files` runs the rule alone. Before it is in the law, run `lawcheck try --rule-file drafts/key-files.mjs --project`.

## 15. List the outside modules a file may use

This step goes on in the repository of step 13. A [`may_use`](law.md#may-use) list names types of the repository. It says nothing about a package, or about a module of Node such as `node:fs`. A script rule can hold a list of those. `file.uses()` tells the rule that a use leaves the repository, but not which module it names, so the rule reads the imports from the tree.

Put the reading into a helper, `.lawcheck/rules/lib/imports.mjs`, because the next step needs it too. For each `import`, `export ... from`, `import()` and `require()` of a TypeScript or JavaScript file, it gives the line, the module and the names taken from it:

```js
const field = (node, name) => node.children.find((child) => child.field === name);

export async function importsOf(file) {
  const { root } = await file.tree();
  if (root === null) return [];
  const textOf = (node) => file.text.slice(node.start, node.end);
  const found = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const loads = node.type === 'call_expression' && ['import', 'require'].includes(textOf(field(node, 'function')));
    const source = loads ? field(node, 'arguments').children.find((child) => child.type === 'string') : field(node, 'source');
    if (source?.type === 'string') found.push({ line: node.line, from: textOf(source).slice(1, -1), names: namesIn(node, textOf) });
    stack.push(...node.children);
  }
  return found;
}

function namesIn(node, textOf) {
  if (node.type === 'import_specifier' || node.type === 'export_specifier') return [{ line: node.line, name: textOf(field(node, 'name')) }];
  return node.children.flatMap((child) => namesIn(child, textOf));
}
```

The rule `outside-modules` holds the list. Write `.lawcheck/rules/outside-modules.mjs`:

```js
import { importsOf } from './lib/imports.mjs';

const ALLOWED = ['zod'];

const packageOf = (from) => from.split('/').slice(0, from.startsWith('@') ? 2 : 1).join('/');

export async function check({ files: [file] }) {
  const outside = (await importsOf(file)).filter(({ from }) => !from.startsWith('.'));
  return outside
    .filter(({ from }) => !ALLOWED.includes(packageOf(from)))
    .map(({ line, from }) => ({ line, message: `imports ${from}, and from outside only ${ALLOWED.join(', ')} may be used here` }));
}
```

`packageOf` turns `zod/mini` into `zod`, and `@shop/money/round` into `@shop/money`. The rule takes a module that starts with `.` for a file of the repository. When your project has an alias for its own files, such as `@/`, leave that out in the same line.

Give the rule its entry under `rules`, and add `outside-modules` to the `rules` of `core`:

```yaml
  outside-modules:
    why: The business logic runs in the browser too, so it needs nothing of Node.
```

Add `src/core/receipt.ts`:

```ts
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { rate } from './price';

export const receipt = [readFileSync, z, rate];
```

```text
$ lawcheck try outside-modules
```

```output
lawcheck: try outside-modules (script rule, enforced)  1 finding in 1 of 4 files

src/core/receipt.ts:1  error[outside-modules]  imports node:fs, and from outside only zod may be used here
  why:  The business logic runs in the browser too, so it needs nothing of Node.
```

A type whose files need another list gets a rule of its own, with the same helper.

## 16. Read the names a file imports

`may_use` allows a whole file. A rule can forbid one name of it. Say that `src/core/price.ts` also exports `resetForTests`, which its tests call and no other code may. The helper of step 15 gives the names, so `.lawcheck/rules/no-test-names.mjs` is short:

```js
import { importsOf } from './lib/imports.mjs';

export async function check({ files: [file] }) {
  const taken = (await importsOf(file)).flatMap(({ from, names }) => names.map((entry) => ({ ...entry, from })));
  return taken.filter(({ name }) => name.endsWith('ForTests')).map(({ line, name, from }) => ({ line, message: `takes ${name} from ${from}, which only a test may do` }));
}
```

Add its entry, and list it on `source`, whose rules also bind the files of `api` and `core`:

```yaml
  no-test-names:
    why: A name that ends with ForTests changes the state of a module while it runs.
```

`src/api/refunds.ts` takes the name under another one:

```ts
import {
  rate,
  resetForTests as reset,
} from '../core/price';

export const refund = [rate, reset];
```

```text
$ lawcheck try no-test-names
```

```output
lawcheck: try no-test-names (script rule, enforced)  1 finding in 1 of 6 files

src/api/refunds.ts:3  error[no-test-names]  takes resetForTests from ../core/price, which only a test may do
  why:  A name that ends with ForTests changes the state of a module while it runs.
```

The finding gives the name as `price.ts` exports it. The helper gives no name for a default import or for `import * as price`, so the rule does not see `price.resetForTests`. The node types come from the grammar of TypeScript, and a rule for another language needs those of its own.

## If it goes wrong

- Lawcheck prints `rule-crashed`, and the message says the rule cannot find a package: the rule imports a package that no `node_modules` below the [root of the law](concepts.md#law) holds. A rule may read files only below the root and in Lawcheck's own folder, the folder where the `lawcheck` package is installed. A monorepo can keep its packages in a `node_modules` above the root, and a rule cannot load them from there. Install the package below the root, or write the code in `.lawcheck/rules/lib/`.
- Lawcheck prints `rule-crashed`, and the message holds `passes 30 seconds`: one call of `check` on one file took longer than 30 seconds. Loading the rule module has its own limit of 30 seconds. Make the rule do less work per file.
- Lawcheck prints `rules-too-slow`: the script rules of one run took over 600 seconds together. Make the rules that "had not finished" faster, or list them on fewer types. A rule that "had not started" was waiting for its turn, so leave it as it is ([rules-too-slow](codes.md#rules-too-slow)).
- Lawcheck prints `rule-crashed` with `writes` or `reads` and a path: the rule wrote a file, or read outside the root. Lawcheck stopped it. A rule may write no file. It may read no file outside the root and Lawcheck's own folder.
- The rule finds nothing in a file where you expected a finding: the file has no type that lists the rule. `lawcheck explain <path>` shows its rules.
- `lawcheck try no-fetch` stops with [`usage`](codes.md#usage): no file has a type that lists the rule. Name the files, or list the rule on a type as in [Add the rule to the law](#_1-add-the-rule-to-the-law).
- `lawcheck check` without a path passes on code that breaks a new rule: without a path or `--full`, it judges the changed files only. `lawcheck check --full` lists the rest as [debt](concepts.md#debt).
- A rule that reads the tree finds nothing where you expected a finding: the rule names a node type or a field that the grammar of the file's language does not have. `lawcheck explain <path> --tree` prints the types and fields of that file's nodes.

Next: [Write a reviewer rule](write-a-reviewer-rule.md)
