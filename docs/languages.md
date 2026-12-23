# Languages and uses

A file of the domain layer imports a file of the command layer. The law forbids that [use](concepts.md#use). A type's `may_use` list names the types its files may use. A file's list in force is the list of its own type, or of the nearest type above it that has one. `lawcheck check` reads the uses of each judged file that has a list in force. It reports each use that the list does not allow as `forbidden-use`.

A reader is the part of Lawcheck that parses the files of one language and reports their uses. Each reader is a part of Runes, a parsing library that the package manager installs with Lawcheck. Each reader loads a grammar. A grammar is a file that describes the syntax of one language. Lawcheck's installation holds 13 grammars.

## The languages whose uses are read

Lawcheck reads twelve languages under thirteen ids, because TypeScript with JSX has an id of its own, `tsx`. Lawcheck takes a file's language from its extension, whatever the case of its letters. For a file whose name has no ending, the type of the file can name the language with [`language`](law.md#language):

| Language id | Files |
|---|---|
| `typescript` | `.ts`, `.mts`, `.cts` |
| `tsx` | `.tsx` |
| `javascript` | `.js`, `.mjs`, `.cjs`, `.jsx` |
| `python` | `.py` |
| `go` | `.go` |
| `rust` | `.rs` |
| `java` | `.java` |
| `kotlin` | `.kt`, `.kts` |
| `csharp` | `.cs` |
| `c` | `.c`, `.h` |
| `cpp` | `.cpp`, `.cc`, `.cxx`, `.c++`, `.hpp`, `.hh`, `.hxx`, `.h++`, `.cppm`, `.ixx`, `.mpp`, `.ipp`, `.inl`, `.tpp`, `.txx`, and a `.h` whose directory holds a C++ file and no `.c` file |
| `php` | `.php` |
| `ruby` | `.rb`, `.rake`, `.gemspec`, `.ru`, and the files named `Rakefile`, `Gemfile`, `Guardfile`, `Capfile` and `Brewfile` |

Lawcheck reads a `.vue` or `.svelte` file through its script block, as TypeScript or JavaScript. Such a file with a relative `<script src>` uses the file that this attribute names. The readers skip a script inside an HTML comment. A `.vue` or `.svelte` file with no script uses nothing.

A reader reports each of these forms as a use:

- an import, or an `export ... from`;
- a type-only import;
- a `declare module` with a path;
- a `require` or an `import()` with a literal string;
- a `vi.mock` or `jest.mock` with a literal path;
- an `#include`;
- a `use`, or a `mod` declaration;
- a path to a crate written in code;
- `require` and `require_relative`;
- a name of the same package written without an import;
- a type named in a declaration, a call or a `new`.

A reader reports no dynamic form of a use, such as `import()` of a variable, `importlib.import_module`, a reflection string or `const_get`.

## Languages that read other files' declarations

In Java, Kotlin, C#, Ruby and Rust, a reader finds the file that a name points to by reading what other files declare. The readers take these languages in four groups: Java with Kotlin, C#, Ruby, and Rust. When a run reads the uses of one file of a group, it also reads the declarations of every file of that group in the repository. Files with a type and files without one count alike. The first such run parses every file of the group. The runs after a `lawcheck check` that read them take the declarations of an unchanged file from the [reader cache](#the-reader-cache). A file with many syntax errors can take long to parse. When the read of one file takes more than 30 seconds, the run stops with [`step-too-slow`](codes.md#step-too-slow) and names the file.

The readers of the other languages find the file of a use by its path. To do it, they read files such as `tsconfig.json`, `go.mod` and `composer.json`.

The Python reader looks for modules in the top folder of the repository, in a `src` folder, and in the source folders that `pyproject.toml` or `setup.cfg` name. It does not read `setup.py`. It also looks in the root of each member of a uv or Poetry workspace, and in the folder that pytest puts on the path for a test file, which pytest calls its `basedir`. A test finds the helper modules that lie there.

The Go reader follows `go.work` and a `replace` with a relative directory of the repository. It does not follow a `replace` that points outside the repository or names another version.

The C# reader gives a file a use of a type of another project only when the file's project reaches that project. A project reaches another when its `.csproj`, or a `Directory.Build.props` above it, holds a `ProjectReference` to it, directly or through the projects in between. A project whose references the reader cannot read reaches every project. An example is a reference path that holds an unknown property. A `.cs` file under no `.csproj` sees every project too.

A project with no `ProjectReference` to another project does not reach it. A use of a type of the other project is then unresolved, with the reason `unfollowed`. It is no `forbidden-use`, so a [plain check](concepts.md#plain-check) passes. The first line of the check counts the use among the unresolved uses. `--json` lists the use. To see a forbidden use between two C# projects, add the `ProjectReference` first.

## The reader cache

Lawcheck keeps what each file of the four groups declares in `.lawcheck/.local/readers/`, one file per group. A later run parses again only the files whose uses it reads and the files that changed since the last run. In a Java repository of 3,267 files, a check of one changed file takes about 0.5 seconds with the cache and 7 seconds without it. In a C# repository of 951 files, it takes about 0.3 seconds with the cache and 4 seconds without it.

Lawcheck finds an entry of the cache by a hash of the path, the text and the grammar of a file, and of the versions of Lawcheck and Runes. Lawcheck uses the entry only while all five stay as they were. A check with the cache gives the same output and exit code as a check without it. A damaged cache file counts as empty. So does a cache file larger than 64 MiB. The next check that reads the group writes the file again.

Lawcheck neither reads nor writes the cache in these cases:

- git lists a file under `.lawcheck/.local/`, in capital or small letters, such as `.lawcheck/.LOCAL/`;
- `.lawcheck/.local/` or its `readers/` folder is a link;
- one of those two folders holds a repository of its own.

A commit therefore cannot bring a cache in. When Lawcheck cannot write the folder, the run gives the same output. The next run parses every file of the group again.

`lawcheck check` writes the cache, when it reads the uses of a file of the group. `doctor`, `try` and `explain` read it and never write it. Until a check wrote it, each `try` of a rule that calls `file.uses()` parses every file of the group again.

To clear the cache, delete `.lawcheck/.local/readers/`. The next run parses every file of each group it reads.

## Unresolved uses

A reader resolves a use to the file that the use names. A use that the readers cannot resolve to a single file is unresolved. The readers report some uses as outside the repository, such as a use of the standard library or of an installed package. Lawcheck does not count those uses.

Lawcheck neither allows nor forbids an unresolved use. By itself, the use changes no exit code. One case differs. A use is `ambiguous` when it could name several files of different types, or files with a type and files without one. Those files are its candidates. Lawcheck counts an ambiguous use as unresolved. When the list in force forbids every candidate, Lawcheck also reports the use as a [`forbidden-use`](codes.md#forbidden-use).

The first line of `check` counts the unresolved uses in the files of the [change](concepts.md#change). Under `--full`, the debt heading counts those of the other files. In `--json`, Lawcheck lists each one with the readers' answer:

| Answer | Reason | Meaning |
|---|---|---|
| `none` | `unfollowed` | the use names a place of the repository that holds no file: a file the build writes and git ignores, an alias or a workspace package whose entry is build output, a name of the repository's own package that no file declares |
| `none` | `unowned` | the use names a file that has no type; `candidates` names it |
| `none` | none | the readers cannot say where it points, as in a Rust file of no Cargo package |
| `ambiguous` | none | the use could name several files of different types, or typed and untyped files. `candidates` lists them. When the list in force forbids every one, the use is also a `forbidden-use`. Otherwise Lawcheck does not judge it |

The readers count these uses as outside the repository:

- TypeScript and JavaScript: an installed package or a Node built-in;
- Python: a module whose top-level name no source folder of the repository holds;
- Go: an import path that no module of the repository holds;
- Rust: a crate the repository does not hold (`std`, a registry dependency);
- PHP: a class under no prefix of the repository's Composer maps;
- Java and Kotlin: a name in a package the repository declares nothing in, a `java.lang` name, a Kotlin default import (`String`, `List`), and a simple name that an import of a whole package from outside the repository can give (`List` under `import java.util.*;`);
- C#: a name that only a namespace from elsewhere can give (`System.Text`);
- C and C++: an `#include <...>` of a header the repository does not hold (`<stdio.h>`);
- Ruby: a gem, the standard library and a constant the repository does not declare (`JSON`).

The readers report two kinds of `#include` as `unfollowed`. The first is a quoted `#include` of a library header (`"gtest/gtest.h"`). The second is an `#include` that needs an `-I` folder of the compiler, in a repository whose `compile_commands.json` is not in git.

## Known limits

- Java, Kotlin and C#: a library can declare a name into a package or namespace of the repository. The readers count that name as the repository's. Its use is then `unfollowed`.
- Java: a class can inherit a member type from a supertype outside the repository, such as `Entry` of a class that extends `java.util.AbstractMap`. The readers count that member type as outside the repository. If the class's package declares a type of the same name, the readers tie the use to that type instead.
- Java and Kotlin: an annotation processor is a tool that the compiler runs to generate code. It can generate a type into the file's own package, such as `AutoValue_Use` or `DaggerAppComponent`. A star import, such as `import java.util.*;`, imports a whole package. If a star import of a library could give the generated type's simple name, the readers count the type as outside. Lawcheck then leaves a use of it out and counts nothing. Without such a star import, the use is `unfollowed`.
- Go: the files of one package can have more than one type. An import of such a package is `ambiguous`. Its `candidates` are the package's files.
- TypeScript: the readers read the `types@<range>` export keys of a package the way TypeScript 7.0.2 reads them.
- C#: a class can inherit a member from a base class outside the repository, such as `ControllerBase.User`. The readers then tie the use to a type of the repository with the member's name.
- Rust `[patch]`: the readers compare no versions. The readers match a GitHub URL as the manifest writes it, letter for letter. In a workspace, they ignore `exclude` and `package.workspace`.
- Rust: the readers skip the paths inside a macro invocation and inside `include!`.
- Line ends: a lone CR is a carriage return with no line feed (LF) after it. In Python, Go, Ruby, C and C++, a file with lone CR line ends can give fewer uses than the same file with LF line ends.
- Line numbers: Lawcheck ends a line at an LF, with or without a CR before it, and never at a lone CR. Lawcheck numbers the lines of uses, findings and waivers this way. It gives each use the number of the line that holds the start of the use. A waiver on that line covers the use, in a file with lone CR line ends too.

## Forms the readers miss

Lawcheck neither judges nor counts a use that a reader misses. It prints nothing about such a use. A [script rule](concepts.md#script-rule) can check the forms that matter to you.

- TypeScript and JavaScript: the readers do not read `import.meta.glob` and `require.context`.
- TypeScript and JavaScript: an alias can sit in a bundler's settings alone, such as Vite or webpack `resolve.alias` and Babel `module-resolver`. The readers read such an alias when its target is `fileURLToPath(new URL('./src', import.meta.url))` or `path.resolve(__dirname, 'src')`. In Babel, they read a relative path as a target too. The readers do not follow an alias written another way, such as through a variable. Lawcheck counts the uses of such an alias as unresolved. Put the alias in `tsconfig.json` `paths` as well.
- Rust: a `mod` with `#[path]` inside an inline module, a function body or a `cfg_if!` branch, or under a `cfg_attr`, gives no use. A `use` in a `cfg_if!` branch gives no use either.
- Java: the readers read a fully qualified name in a field type. The readers do not read it in a call, an annotation or `Class.forName`.
- Python: Lawcheck counts `from . import x` as unresolved when `x` is a name that `__init__.py` defines. It judges `from .m import x` and `from pkg.m import x`.

### Forms of each language that no reader reads

| Language | Forms with no use |
|---|---|
| TypeScript and JavaScript | `import()` of a variable or of a template string that holds `${}`, `require.resolve`, `import.meta.resolve`, `import.meta.glob`, `require.context`, an alias written in a form the first bullets above do not name, a JSDoc `@import` type, a triple-slash reference, `export interface I extends import('x').T {}` |
| Vue and Svelte | the template |
| Python | `importlib.import_module`, `__import__`, `__all__`, `setup.py` |
| Go | a name used within one package, cgo, a `replace` by another version or by a directory outside the repository |
| Rust | a path inside a macro invocation, a macro that `#[macro_export]` exports, `include!`, a `#[path]` inside an inline module, a function body, a `cfg_if!` branch or a `cfg_attr`, a `use` in a `cfg_if!` branch, a `[patch]` without a path |
| Java | a fully qualified name written in a call, an annotation or a constant, such as `com.b.Util.run()`, `@com.acme.Audit` or `com.acme.Color.RED`; a reflection string; a module import |
| Kotlin | a call written fully qualified, of a constructor, a function or a companion member, such as `com.acme.Foo()`; a use between two files without `package` |
| C# | a reflection string, `nameof`, a type behind `extern alias`, a nested type of a base class that the file reaches only through another file's `global using` |
| C | `#embed`, an `#include` through a macro, a use by name that the linker joins |
| C++ | a module: `import`, a partition, a header unit, `import std`; and the forms of C |
| PHP | `use function`, `use const`, `require` of a path with no `__DIR__`, `new $var`, `class_alias`, a class name built from strings |
| Ruby | `const_get`, `autoload` |

Three of these forms still leave an unresolved use with the reason `unfollowed`, and `check` counts that use. The three are a call of a Rust macro that `#[macro_export]` exports, a Java name that only a module import gives, and the C# nested type of the table.

The Kotlin reader reads a file with syntax errors in spans. A use after an error can then go missing.

## A configuration file a reader cannot read

A reader reads some configuration files to find the file that a use names: `tsconfig.json` and `jsconfig.json` for aliases, `package.json` for workspace packages, `composer.json` for the maps of PHP classes, `compile_commands.json` for include folders, and `pnpm-workspace.yaml` for packages. When such a file does not parse, the reader goes on without it. Every use that goes through the file is then unresolved. A law that forbids such a use then looks kept.

`lawcheck doctor` reads the uses of the files whose `may_use` list is in force. Its `readers` check prints one line for each configuration file that a reader consulted and could not read. The line names the file. When the parser gives them, the line also names the line and the column of the failure. The check then shows `note`. `doctor` still exits 0. The lines are the same with `--base` and without it. `lawcheck check` prints nothing about the file. A file that no use needs gets no line.

An alias written in a form the reader does not follow, such as a variable in `vite.config.ts`, is no file that failed to parse. `doctor` prints no line for it. The uses through that alias are unresolved, as [Forms the readers miss](#forms-the-readers-miss) says.

## uses-not-read

Lawcheck has no reader for some languages, such as Swift. If a file of such a language has a `may_use` list in force, Lawcheck cannot check its uses against the list. It warns with `uses-not-read`, so that it does not show the list as kept:

```text
.lawcheck/law.yaml:4  warning[uses-not-read]  1 file of type domain is not read for uses: 1 .swift
```

Lawcheck gives this warning once per type, at the type's line in the law. In the message, it counts the files by extension, such as `1 .swift`. The warning never fails a run. A waiver cannot drop it. To clear it, narrow the type's `paths` to files with a reader, or give the other files a type without a list. `lawcheck doctor` counts these files in its `readers` check.

Under `--full`, these files are no [debt](concepts.md#debt), because nothing in them breaks the law. The debt line counts them apart, as `debt (not from this change): none, 36 files not read for uses`.

Documents and data files get no warning, and no count holds them. Lawcheck tells them by these endings: `.json`, `.json5`, `.jsonc`, `.jsonl`, `.ndjson`, `.yaml`, `.yml`, `.toml`, `.ini`, `.cfg`, `.conf`, `.properties`, `.csv`, `.tsv`, `.xml`, `.plist`, `.svg`, `.md`, `.markdown`, `.txt`, `.rst`, `.adoc`, `.sql`, `.graphql`, `.gql`, `.lock`, `.snap`, `.map` and `.po`. Any other ending keeps the warning. So do `.css`, `.html`, `.mdx` and `.proto`, because such files name other files.

Lawcheck reads the uses of a file of any size, as long as the run stays within its [memory and time](slow-check.md#the-limits-of-a-run).

## parser-failed

Lawcheck stops the run with `parser-failed` and exit 2 in two cases: it cannot load a grammar, or a reader fails on a file.

Next: [Waivers](waivers.md)
