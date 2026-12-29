# The law file

An agent writes a database call into a page component. The build stays green. The law is the file `.lawcheck/law.yaml`. In it, you name the kinds of files the repository has. Each kind is a [type](concepts.md#type). For each type, you list the [rules](concepts.md#rule) its files keep. Under a law whose page components may not use the database code, Lawcheck reports that call as [`forbidden-use`](codes.md#forbidden-use).

Lawcheck looks for `.lawcheck/law.yaml` in the current directory, then in each directory above it. The nearest directory that holds it is the root of the law. Lawcheck runs git and the script rules in the root. Every path of the law starts there. When the root lies below the top of the git work tree, Lawcheck judges only the files below the root.

The law file holds at most 1 MiB, 10,000 rules and 1,000 types, subtypes included. When the law passes one of these limits, Lawcheck stops the run with `file-too-large`.

## Keys

| Key | In | Value |
|---|---|---|
| `lawcheck` | top | `MAJOR.MINOR.PATCH`, required |
| `required` | top | patterns of files that must have a type |
| `ignored` | top | patterns of files that the law leaves out |
| `data` | top | endings of data files |
| `rules` | top | rule id to rule |
| `types` | top | type id to root type |
| `signers` | top | signer name to public key |
| `why` | rule | one line, required |
| `status` | rule | `enforced` or `advisory` |
| `scope` | rule | `files` or `project` |
| `context` | rule | paths |
| `companion` | rule | a path |
| `reviewer` | rule | a name under `reviewers` of the config |
| `about` | type | one line |
| `paths` | type | patterns, required |
| `content` | type | a regular expression |
| `rules` | type | rule ids |
| `may_use` | type | type ids |
| `language` | type | a language id |
| `types` | type | type id to subtype |
| `waivers` | type | `true` or `false` |

Lawcheck stops with `law-invalid` in these cases:

- a key outside the table;
- a key written twice;
- an empty file;
- a value of the wrong kind.

When a key outside the table differs by one or two letters from a known key, the `law-invalid` message ends with a hint that names the known key, such as `(did you mean 'paths'?)`.

In YAML, an anchor such as `&base` marks a value. An alias such as `*base` stands for that value. Lawcheck reads each alias as the value of its anchor.

Lawcheck stops with `law-invalid` when a type holds itself through an alias. For example, a subtype `again: *source` under `source: &source` makes `source` hold itself.

The law below uses every key of the table except `required`, `ignored`, `signers`, `scope`, `context`, `companion`, `reviewer`, `may_use`, `waivers` and `language`:

```yaml
lawcheck: 0.1.0

rules:
  no-console:
    why: Only the command layer writes to the terminal.
  no-todo:
    why: A TODO without an issue number gets forgotten.
    status: advisory

types:
  source:
    about: Everything that ships.
    paths: ["src/**/*.ts", "!src/**/*.d.ts"]
    rules: [no-todo]
    types:
      library:
        about: Code the commands call.
        paths: ["src/core/**"]
        rules: [no-console]
      command:
        about: The command layer.
        paths: ["src/cli/**"]
  script:
    about: Executable helpers.
    paths: ["tools/**/*.{mjs,js}"]
    content: "^#!"
    rules: [no-todo]
```

## lawcheck

`lawcheck` holds the version of the law's format, such as `0.1.0`. The value has the form `MAJOR.MINOR.PATCH`, and it names the first Lawcheck that can read the whole law. `lawcheck init` writes the number of the Lawcheck that runs it, without the part after `-` of an alpha version. A law with an older number needs no edit.

A law with a higher number than the Lawcheck that runs it works as any other when that Lawcheck can read all of it. When the law holds a key or a value that the Lawcheck does not know, `check`, `explain` and `doctor` stop with `law-invalid` and say to update: `this Lawcheck, 0.3.0, does not know 'scope'; the law is written for 0.4.0`.

That message needs a true number. When a law uses something newer than its number, `lawcheck check` says so in a note and names the version to write. These came after 0.1.0: `scope`, `language` and a `/` or a `**` inside a brace of a pattern in 0.2.0, and `data` and `reviewer` in 0.3.0.

## data

`data` adds endings to the built-in list of documents and data files, for which Lawcheck never gives [`uses-not-read`](languages.md#uses-not-read). Each item is a dot and an ending, such as `data: [".avsc", ".hbs"]`, in any case of its letters. An ending of a language that Lawcheck reads, such as `.ts`, is `law-invalid`, and so is a value that is no single ending, such as `.d.ts`. Lawcheck 0.2.0 and older stop on the key.

## required

`required` lists the patterns of the files that must have a type. The section "Patterns" below gives their syntax. A text file is the finding `untyped-file` when all three of these hold:

- git lists the file;
- a pattern of `required` matches it;
- no type takes it.

With `required: ["src/**"]`, a file that an agent adds in a new folder `src/gen/` fails the check until a type takes it.

Take `required: ["src/**"]` and a type whose `paths` take only `src/**/*.ts`. A stylesheet in `src/` is then `untyped-file`, and so is an empty placeholder file there. A `!` pattern leaves those files out of `required`, as in `required: ["src/**", "!src/**/*.css"]`.

`untyped-file` is an error in the [change](concepts.md#change), like `forbidden-use`. In [debt](concepts.md#debt), it is a warning. A file that loses its type in the change is no debt once the change edits or moves it ([Files that moved or are new](change.md#files-that-moved-or-are-new)). A binary file, a symbolic link and a file under `ignored` are never `untyped-file`. Without `required`, a file that no type takes is no finding.

A non-empty `required` needs at least one pattern without `!`. A pattern that breaks the syntax of the section "Patterns" is `law-invalid`.

## ignored

`ignored` lists the patterns of the files that the law leaves out. A file that a pattern of `ignored` matches has no type, even when the paths of a type match it. No rule judges an ignored file. Lawcheck reads no [waiver](concepts.md#waiver) in it. An ignored file is never `untyped-file`. A `may_use` list in force forbids each use of an ignored file (section "A use of an ignored file" below).

`ignored` suits generated code inside a folder under `required`, when no code with a list uses it. An example is `ignored: ["src/gen/**"]`. A non-empty `ignored` needs at least one pattern without `!`.

### A use of an ignored file

A `may_use` list names types, and an ignored file has none. So no list can allow a use of it, and Lawcheck reports the use as [`forbidden-use`](codes.md#forbidden-use). Use this to keep code away from a folder. When code may import the files, give them a type instead.

In this repository, `.repos/` holds copies of other repositories that the agent reads. The build writes `src/generated/`, which `.gitignore` names. `src/web/button.ts` imports from both and from a stylesheet:

```ts
import { kit } from '../../.repos/kit/button';
import './button.css';
import { icons } from '../generated/icons';

export const button = kit + icons.save;
```

The law ignores the copies and the stylesheets:

```yaml
lawcheck: 0.1.0

ignored: [".repos/**", "src/**/*.css"]

types:
  web:
    about: The pages and their parts.
    paths: ["src/web/**"]
    may_use: [web]
```

```text
$ lawcheck check src/web/button.ts
```

```output
lawcheck: FAIL  2 errors in 1 named file, 1 unresolved use

src/web/button.ts:1  error[forbidden-use]  web may not use .repos/kit/button.ts, which has no type; its may_use is [web]
  why:  a type's may_use names every type its files may use
src/web/button.ts:2  error[forbidden-use]  web may not use src/web/button.css, which has no type; its may_use is [web]

next: fix src/web/button.ts:1
```

- Line 1 is a ban this team wants. `ignored` and the list hold it together, so "never import from `.repos`" needs no [script rule](concepts.md#script-rule).
- Line 2 is an import the team wants to keep, so the stylesheets need a type.
- Line 3 names a file that git does not list. Lawcheck cannot tell its type, so it counts the use as unresolved and fails nothing ([Unresolved uses](languages.md#unresolved-uses)).

This law gives the stylesheets a type, takes them out of `web` and names the new type in the list of `web`:

```yaml
lawcheck: 0.1.0

ignored: [".repos/**"]

types:
  web:
    about: The pages and their parts.
    paths: ["src/web/**", "!src/**/*.css"]
    may_use: [web, style]
  style:
    about: The stylesheets, which the pages import.
    paths: ["src/**/*.css"]
```

The check now reports line 1 alone. Text files such as `.svg` and `.json` work the same way. A binary file, such as a `.png`, needs no type, because Lawcheck judges no use of it.

## rules

`rules` maps each rule id to its rule. Each rule has one file in `.lawcheck/rules/` (section "Rule files" below). Lawcheck judges no file against a rule that no type lists, unless the rule is about the whole project. `lawcheck explain --rule <id>` says when no type lists the rule.

### why

`why` is one line of at most 200 characters. Every rule needs it. Lawcheck prints it under each finding of the rule. Each prompt that Lawcheck sends for a reviewer rule holds it.

### status

`status` is `enforced`, the default, or `advisory`. A finding of an enforced rule in the [change](concepts.md#change) is an error. An error makes the run exit 1. A finding of an advisory rule is a warning. A warning leaves the exit code at 0.

### scope

`scope` is `files`, the default, or `project`. A rule with `scope: project` is about the whole project: Lawcheck calls it once in each check of the change, with `--full` and `--strict` too, and gives it every file git lists. Use it for a requirement such as "this file must exist" or "these two lists agree" ([Write a rule about the whole project](write-a-script-rule.md#_14-write-a-rule-about-the-whole-project)).

An enforced one blocks every check until the project keeps the rule, whoever broke it. Its findings are never [debt](concepts.md#debt).

These are `law-invalid`:

- another value of `scope`;
- a type that lists a rule about the whole project, which needs no type;
- `scope: project` on a reviewer rule.

Lawcheck 0.1.0 stops on the key, so update it on each machine and in CI before you write `scope`.

### context

`context` is a list of paths from the root of the law. Only a [reviewer rule](concepts.md#reviewer-rule) takes it. On a script rule, `context` is `law-invalid`. Each path must name a file that git lists. That file must not be binary. The reviewer is the model that judges a reviewer rule. It reads each `context` file beside every file it judges for the rule (`lawcheck docs reviewer-rules`).

### companion

`companion` is the path of a JavaScript module (an ES module) in `.lawcheck/rules/lib/`. Only a reviewer rule takes it. For each file that the rule judges, the module returns a list of paths. The files of those paths go into the prompt for that file, after the files of `context`. With `companion: .lawcheck/rules/lib/spec-of-test.mjs`, a rule can send each test to the reviewer with the spec it covers (`lawcheck docs reviewer-rules`).

On a script rule, `companion` is `law-invalid`. On a reviewer rule, `companion` is `law-invalid` when its path is one of these:

- a path outside `.lawcheck/rules/lib/`;
- a path that git does not list;
- the path of a binary file.

### reviewer

`reviewer` is the name of one of the [reviewers](config.md#several-reviewers) of `.lawcheck/config.yaml`, such as `reviewer: careful`. Only a reviewer rule takes it. Without it, the default reviewer judges the rule. The law holds the name alone, never a provider or a model. On a script rule, `reviewer` is `law-invalid`. A name the config does not hold is `law-invalid` too: `check`, with or without `--review`, stops on it, as do the other commands that judge by the law or show it. `prime` does not: it prints the law's summary as if the name were there.

## types

`types` maps each type id to its type.

To find why a file you have has its type, run `lawcheck explain <path>` on it.

### about

`about` is one line that describes the type. `lawcheck explain` and `lawcheck prime` print it.

### paths

`paths` lists the patterns of the type's files. Every type needs it. At least one of its patterns must have no `!`. The section "Patterns" below gives their syntax.

### content

`content` is a JavaScript regular expression with the flag `m`. With that flag, `^` and `$` match at the start and the end of each line. A file that matches `paths` takes the type only when the expression matches a part of its text. An expression that JavaScript cannot compile is `law-invalid`. The message gives JavaScript's own words.

### rules

`rules` lists the ids of the rules that the type's files keep. Each id must be a rule of the law. An id listed twice counts once.

### may_use

`may_use` lists the types whose files this type's files may [use](concepts.md#use). The list in force for a type is its own `may_use`. A type without the key takes the list of the nearest type above it in the tree that has one. With no list on the type or above it, a file of the type may use any file. Lawcheck then reads none of the uses of that file.

The target of a use is the file it points to. A list in force works this way:

- it allows a target whose type is a listed type or a subtype of one;
- a type may use its own files only when its list names it;
- `may_use: []` allows no use;
- no list allows a use of a file that has no type;
- each id of the list must be a type of the law.

Lawcheck does not judge a use of a binary file. It does not judge a file's use of itself either. Lawcheck reports each use that the list in force does not allow as the finding `forbidden-use`. `lawcheck docs languages` lists, for each language, the forms of a use that Lawcheck reads.

### Layers inside one application

A list that names a type allows its subtypes too. So a layer whose list names its own application may use every layer of it.

Take a shop in `apps/shop/`. Its settings, `shop.config.ts`, and its `schema/` lie outside `src/`. The database code needs both, and it may not use the services. With `may_use: [shop-db, shop]` it could use the services as well. Give the files outside `src/` a subtype of their own, here `shop-base`, and name that one:

```yaml
lawcheck: 0.1.0

types:
  shop:
    about: The shop, one application.
    paths: ["apps/shop/**"]
    types:
      shop-base:
        about: The settings and the schema, which lie outside src.
        paths: ["apps/shop/*", "apps/shop/schema/**"]
        may_use: [shop-base]
      shop-db:
        about: The database access.
        paths: ["apps/shop/src/db/**"]
        may_use: [shop-db, shop-base]
      shop-services:
        about: The business logic.
        paths: ["apps/shop/src/services/**"]
        may_use: [shop-services, shop-db, shop-base]
```

`apps/shop/src/db/orders.ts` imports the settings, the schema and a service:

```ts
import { url } from '../../shop.config';
import { orders } from '../../schema/orders';
import { total } from '../services/total';

export const find = [url, orders, total];
```

```text
$ lawcheck check apps/shop
```

```output
lawcheck: FAIL  1 error in 5 named files

apps/shop/src/db/orders.ts:3  error[forbidden-use]  shop-db may not use shop-services (apps/shop/src/services/total.ts); its may_use is [shop-db, shop-base]
  why:  a type's may_use names every type its files may use

next: fix apps/shop/src/db/orders.ts:3
```

`apps/shop/src/main.ts`, which starts the shop, matches no subtype, so its type is `shop`. `shop` has no list, and `main.ts` may use every layer. No layer names `shop`, so none may use `main.ts`.

### language

`language` says in which language Lawcheck reads the files of the type whose name has no ending, such as `tools/deploy`. It takes one of the ids of `lawcheck docs languages`, such as `python` or `bash`. Another value is `law-invalid`. A subtype without the key takes the language of the nearest type above it that has one, and a subtype may set its own.

A name that shows the language says it alone: a `.py` file is read as Python and `Rakefile` as Ruby under every `language`. A name with another ending, such as `README.md`, stays as it is. A dot that opens a name starts no ending, so `.deploy` has none. Without `content`, the type takes every file its `paths` match, so a `LICENSE` there is read as the language too. Lawcheck never reads the first line of a file to find its language. To take only the files that start with a line such as `#!/usr/bin/env python3`, give the type `content: "^#!.*python"`. The id of a script for `sh` is `bash`. Lawcheck takes no short names such as `sh`.

A file read this way has what every file of that language has: a [syntax tree](script-rules.md#the-syntax-tree), its uses, `may_use`, and in Java, Kotlin, C#, Ruby, Rust and Swift the names it declares. `lawcheck explain <path>` names the language and the type that gives it.

A use of such a file is found when the language names the file whole, or names it by a name the file declares: an `#include` with quotes in C and C++, a `require __DIR__ . "/..."` in PHP, a `source` in a shell script, a class of a Ruby file. An import written without an ending does not reach it, because Lawcheck looks for that name with an ending of the language. This holds for `import './deploy'` in JavaScript, `from . import deploy` in Python and `require_relative 'deploy'` in Ruby. Lawcheck counts such a use as [unresolved](languages.md#unresolved-uses).

Lawcheck 0.1.0 stops on the key, so update it on each machine and in CI before you write `language`.

### types

`types` holds the subtypes of the type, with the same keys (section "The type of a file" below).

### waivers

With `waivers: false`, Lawcheck reads a [waiver](concepts.md#waiver) marker in the type's files as plain text. A documentation page or a test can then quote the marker and keep its type, and the quote waives nothing. Without the key, a type takes the value of its parent. In a type at the top of `types` without the key, Lawcheck reads waivers.

## signers

`signers` maps the name of each signer to a public key. A pass is a line of `.lawcheck/verdicts` that records the [verdict](concepts.md#verdict) pass of a reviewer rule. A signer holds a key that signs passes ([Signed passes](reviewer-rules.md#signed-passes)). Each public key is an Ed25519 key of 43 characters of base64url. A name is kebab-case, as an id is (section "Ids" below). When the law names signers, a pass counts only when one of them signed it. Lawcheck stops with `law-invalid` when `signers` names no signer. It stops the same way when a key has another form.

## Ids

A rule id and a type id are kebab-case: lower-case letters and digits, in words joined by `-`. The pattern is `[a-z0-9]+(-[a-z0-9]+)*`. Each type id may appear once in the whole tree of types. YAML reads some keys as no string, such as `true` or `12`. Such a key is `law-invalid`. Write it in quotes.

A rule id may not equal a code of Lawcheck (`lawcheck docs codes` lists the codes). The reserved ids include `forbidden-use`, `uses-not-read`, `untyped-file`, `parser-failed` and `already-initialized`.

## Patterns

A pattern matches the whole path from the root. A segment is the part of a path between two `/`, or before the first or after the last. A pattern tells upper case from lower case on every system.

- `*` matches any run of characters without `/`, the empty run included. `?` matches one such character. A leading dot in a name is a character like any other: `*` matches `.env`.
- `**` is a whole segment. Before the last segment, it matches any number of directories, none included. As the last segment, it matches every file below its directory at any depth. It does not match the path of the directory itself.
- `{a,b}` matches one of its alternatives. An alternative is not empty. It holds no `{`, `}` or `,`, and it may hold `*`, `?` and `/`.
- A pattern with a `/` or a `**` inside a brace means the patterns it writes out: `{apps/web,packages}/**` is `apps/web/**` and `packages/**`. Each written pattern keeps the rules of this list. One pattern writes out at most 256.
- Every other character matches itself. A pattern has no escape character.
- A leading `!` makes the pattern an exclusion. A file matches a list when it matches one plain pattern and no exclusion. The order of the list does not matter.

Lawcheck refuses these patterns with `law-invalid`:

- an empty pattern, or a pattern with an empty segment;
- a segment `.` or `..`;
- `**` beside other characters in one segment;
- `!` alone;
- a brace that is nested, unclosed or unopened, or that holds an empty alternative;
- a pattern with a `/` or a `**` inside a brace that makes a `**` of two `*` at the edge of a brace, such as `src/{a/*,b}*`;
- a pattern that writes out more than 256 patterns.

## The type of a file

Lawcheck takes the regular files that `git ls-files --cached --others --exclude-standard` lists at the root. These listed files have no type:

- a symbolic link;
- a file that git does not track and `.gitignore` names;
- `.lawcheck/verdicts` and `.lawcheck/.gitattributes`;
- a binary file, which Lawcheck tells by a byte of value 0 in its first 8,000 bytes;
- a file that a pattern of `ignored` matches.

Lawcheck judges a file like any other when its name holds a line break, a carriage return, a backslash or bytes that are not UTF-8. It prints such a name with `\n`, `\r`, `\\` and `\xHH` in their place.

A submodule is a git repository held inside another one. Lawcheck judges no file of a submodule, or of another repository inside this one. It prints a note when the paths of a type reach into one.

Lawcheck tests a file against the types at the top of `types`, `paths` first and then `content`. It then tests the file against the subtypes of the type that matched, one level at a time. The deepest match is the type of the file. The rules of every type on the way down bind the file, each rule once. No rule judges a file that no type matches. Under `required`, such a file is the finding `untyped-file`.

When two types of one level both match a file, every run stops with `type-overlap` and exit 2. To split two types by path, add a `!` pattern to one of them. To give some files of a type a type of their own by their text, make a subtype with a `content` expression under that type ([Types for an existing project](types-for-a-project.md#_14-give-the-tests-beside-the-code-a-type-by-their-text)). Take two types of one level with the same `paths`, where only the second has a `content` expression. The two overlap, because the first type matches every file that the second one matches. `lawcheck explain <path>` shows how a file got its type.

## Rule files

Each rule has one file in `.lawcheck/rules/`:

- `<id>.mjs` for a script rule (`lawcheck docs script-rules`);
- `<id>.md` for a reviewer rule (`lawcheck docs reviewer-rules`).

Lawcheck stops with exit 2 and one of two codes when the rule files do not match the law:

- `rule-missing-file`, for a rule with neither file, or with a reviewer file that holds only whitespace;
- `rule-file-without-entry`, for a rule with both files, and for any other file in `.lawcheck/rules/` outside `.lawcheck/rules/lib/`.

A script rule keeps the code it imports in `.lawcheck/rules/lib/`. The companion of a reviewer rule lies there too. Lawcheck sees only the files that git lists, so a rule file that git does not track and `.gitignore` names counts as missing. A rule file that is a symbolic link counts as missing too, because Lawcheck reads no rule through a link. The error then says so and names the link.

Next: [Settings](config.md)
