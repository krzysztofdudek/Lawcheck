# Languages and uses

A file of the domain layer imports a file of the command layer. The law forbids that [use](concepts.md#use). A type's `may_use` list names the types its files may use. A file's list in force is the list of its own type, or of the nearest type above it that has one. `lawcheck check` reads the uses of each judged file that has a list in force. It reports each use that the list does not allow as `forbidden-use`.

A reader is the part of Lawcheck that parses the files of one language and reports their uses. Lawcheck takes each reader from Runes, a parsing library that the package manager installs with it. Each reader loads a grammar. A grammar is a file that describes the syntax of one language. Lawcheck's installation holds 18 grammars.

## The languages whose uses are read

Lawcheck reads seventeen languages under nineteen ids. TypeScript with JSX has an id of its own, `tsx`. Shell scripts have two, `bash` and `zsh`. Lawcheck takes a file's language from its extension, whatever the case of its letters. For a file whose name has no ending, the type of the file can name the language with [`language`](law.md#language):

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
| `css` | `.css` |
| `scss` | `.scss` |
| `html` | `.html`, `.htm` |
| `swift` | `.swift` |
| `bash` | `.sh`, `.bash`, `.bats`, `.ksh`, `.command`, `.ebuild`, `.eclass`, and files such as `.bashrc`, `.profile`, `.envrc` and `PKGBUILD` |
| `zsh` | `.zsh`, `.zsh-theme`, and files such as `.zshrc` and `.zshenv` |

`bash` stands for `sh`, `dash`, `ksh` and bats too. Both ids of shell scripts share one grammar, which does not know all of the syntax of zsh.

Lawcheck reads a `.vue` or `.svelte` file through its script block, as TypeScript or JavaScript. Such a file with a relative `<script src>` uses the file that this attribute names. The readers skip a script inside an HTML comment. A `.vue` or `.svelte` file with no script uses nothing.

An import of a package of the same repository is a use of that package even when no `package.json` declares it. This holds under pnpm too, where such an import would not run.

A reader reports each of these forms as a use:

- an import, or an `export ... from`;
- a type-only import;
- a `declare module` with a path;
- a `require` or an `import()` with a literal string;
- a `vi.mock` or `jest.mock` with a literal path;
- a `new URL('./rows.json', import.meta.url)` with a literal address;
- the `templateUrl`, `styleUrl` and `styleUrls` of an Angular or Stencil `@Component`;
- an `#include`;
- a `use`, or a `mod` declaration;
- a path to a crate written in code;
- `require` and `require_relative`;
- a name of the same package written without an import;
- a type named in a declaration, a call or a `new`;
- in a stylesheet, an `@import`, a `url()`, a `composes ... from`, and what Sass loads with `@use` and `@forward`;
- in a page, the scripts, stylesheets, images, media and frames its elements load, such as `<script src>` and `<img src>`;
- in a shell script, what it loads with `source` or `.`, and each script or program of the repository it runs by a path, such as `bash lib/build.sh`;
- in a Swift file, an `import` of a module of the repository, and each type and macro it names.

`new URL` names one exact file. `new URL('./worker.js', import.meta.url)` does not find `worker.ts`, and is then [unresolved](#unresolved-uses). An address that names a folder, such as `new URL('./rows/', import.meta.url)`, is no use.

A reader reports no dynamic form of a use, such as `import()` of a variable, `importlib.import_module`, a reflection string or `const_get`.

## Languages that read other files' declarations

In Java, Kotlin, C#, Ruby, Rust and Swift, a reader finds the file that a name points to by reading what other files declare. The readers take these languages in five groups: Java with Kotlin, C#, Ruby, Rust, and Swift. When a run reads the uses of one file of a group, it also reads the declarations of every file of that group in the repository. Files with a type and files without one count alike. The first such run parses every file of the group. The runs after a `lawcheck check` that read them take the declarations of an unchanged file from the [reader cache](#the-reader-cache). A file with many syntax errors can take long to parse. When the read of one file takes more than 30 seconds, the run stops with [`step-too-slow`](codes.md#step-too-slow) and names the file.

The readers of the other languages find the file of a use by its path. To do it, they read files such as `tsconfig.json`, `go.mod` and `composer.json`.

The Python reader looks for modules in the top folder of the repository, in a `src` folder, and in the source folders that `pyproject.toml` or `setup.cfg` name. It does not read `setup.py`. It also looks in the root of each member of a uv or Poetry workspace, and in the folder that pytest puts on the path for a test file, which pytest calls its `basedir`. A test finds the helper modules that lie there.

The Go reader follows `go.work` and a `replace` with a relative directory of the repository. It does not follow a `replace` that points outside the repository or names another version.

The C# reader gives a file a use of a type of another project only when the file's project reaches that project. A project reaches another when its `.csproj`, or a `Directory.Build.props` above it, holds a `ProjectReference` to it, directly or through the projects in between. A project whose references the reader cannot read reaches every project. An example is a reference path that holds an unknown property. A `.cs` file under no `.csproj` sees every project too.

A project with no `ProjectReference` to another project does not reach it. A use of a type of the other project is then unresolved, with the reason `unfollowed`. It is no `forbidden-use`, so a [plain check](concepts.md#plain-check) passes. The first line of the check counts the use among the unresolved uses. `--json` lists the use. To see a forbidden use between two C# projects, add the `ProjectReference` first.

The Swift reader learns from `Package.swift` which files make up a module. It reads the file as text and never runs it. A project that only Xcode, XcodeGen or Tuist builds has no such file. The reader then cannot tell which files share a module, so a type of the project's own is `unfollowed`. The same holds for Swift files that Bazel builds. `lawcheck check` then warns with [`uses-not-read`](#uses-not-read), and `lawcheck doctor` names a project of Xcode, XcodeGen or Tuist ([What a reader cannot read](#a-configuration-file-a-reader-cannot-read)).

Without such a `Package.swift`, a type of the system, such as `String`, is `unfollowed` in two places: inside an extension of a type from another file, and inside a type whose superclass or protocol comes from another file. The other type could declare a `String` of its own, and the reader cannot follow it to see. Such uses only raise the count of [unresolved uses](#unresolved-uses), and no check fails for them.

A shell script does not say from which folder a person starts it. The reader looks for the files of the repository that a path can mean. One file is the use. Several files make the use `ambiguous`.

## The reader cache

Lawcheck keeps what each file of the five groups declares in `.lawcheck/.local/readers/`, one file per group. A later run parses again only the files whose uses it reads and the files that changed since the last run. In a Java repository of 3,267 files, a check of one changed file takes about 0.5 seconds with the cache and 7 seconds without it. In a C# repository of 951 files, it takes about 0.3 seconds with the cache and 4 seconds without it.

Lawcheck finds an entry of the cache by a hash of the path, the text and the grammar of a file, and of the versions of Lawcheck and Runes. Lawcheck uses the entry only while all five stay as they were. A check with the cache gives the same output and exit code as a check without it. A damaged cache file counts as empty. So does a cache file larger than 64 MiB. The next check that reads the group writes the file again.

Lawcheck neither reads nor writes the cache in these cases:

- git lists a file under `.lawcheck/.local/`, in capital or small letters, such as `.lawcheck/.LOCAL/`;
- `.lawcheck/.local/` or its `readers/` folder is a link;
- one of those two folders holds a repository of its own.

A commit therefore cannot bring a cache in. When Lawcheck cannot write the folder, the run gives the same output. The next run parses every file of the group again.

`lawcheck check` writes the cache, when it reads the uses of a file of the group. `doctor`, `try` and `explain` read it and never write it. Until a check wrote it, each `try` of a rule that calls `file.uses()` parses every file of the group again.

To clear the cache, delete `.lawcheck/.local/readers/`. The next run parses every file of each group it reads.

## The uses of one file

`lawcheck explain <file> --uses` lists each use of the file, with its line, where it leads, the type of that file and what `may_use` says:

```text
app/a.ts
  type:  app  (app)
  may use:  lib
  uses:
    1  node:fs  outside the repository  allowed
    2  lib/l.ts  lib  allowed
    3  db/d.ts  db  forbidden
    4  ./gone.js  unresolved: unfollowed
```

A use that leaves the repository is always `allowed`, because `may_use` restricts only files of the repository. A file with no type says `no type`, and a binary file says `binary`. A use that may name several files lists them, and it is `forbidden` only when `may_use` forbids each of them. A file with no type has no list, so nothing forbids its uses. A use of the file by itself is left out.

A file that no reader takes gets one line that says so, and exit 0. A folder, a missing file, a file that git ignores, a symbolic link and a binary file end the command with `usage`. The command reads the whole repository, as `check` does, and runs no rule.

## Unresolved uses

A reader resolves a use to the file that the use names. A use that the readers cannot resolve to a single file is unresolved. The readers report some uses as outside the repository, such as a use of the standard library or of an installed package. Lawcheck does not count those uses.

Lawcheck neither allows nor forbids an unresolved use. By itself, the use changes no exit code. One case differs. A use is `ambiguous` when it could name several files of different types, or files with a type and files without one. Those files are its candidates. Lawcheck counts an ambiguous use as unresolved. When the list in force forbids every candidate, Lawcheck also reports the use as a [`forbidden-use`](codes.md#forbidden-use).

The first line of `check` counts the unresolved uses in the files of the [change](concepts.md#change). Under `--full`, the debt heading counts those of the other files. In `--json`, Lawcheck lists each one with the readers' answer:

| Answer | Reason | Meaning |
|---|---|---|
| `none` | `unfollowed` | the use names a place of the repository that holds no file: a file the build writes and git ignores, an alias or a workspace package whose entry is build output, a name of the repository's own package that no file declares, an address that a template fills in, or a program a script runs, such as `./configure` |
| `none` | `unowned` | the use names a file that has no type; `candidates` names it |
| `none` | none | the readers cannot say where it points, as in a Rust file of no Cargo package |
| `ambiguous` | none | the use could name several files of different types, or typed and untyped files. `candidates` lists them. When the list in force forbids every one, the use is also a `forbidden-use`. Otherwise Lawcheck does not judge it |

The readers count these uses as outside the repository:

- TypeScript and JavaScript: an installed package, a Node built-in, or a name with a scheme, such as `node:fs`;
- Python: a module whose top-level name no source folder of the repository holds;
- Go: an import path that no module of the repository holds;
- Rust: a crate the repository does not hold (`std`, a registry dependency);
- PHP: a class under no prefix of the repository's Composer maps;
- Java and Kotlin: a name in a package the repository declares nothing in, a `java.lang` name, a Kotlin default import (`String`, `List`), and a simple name that an import of a whole package from outside the repository can give (`List` under `import java.util.*;`);
- C#: a name that only a namespace from elsewhere can give (`System.Text`);
- C and C++: an `#include <...>` of a header the repository does not hold (`<stdio.h>`);
- Ruby: a gem, the standard library and a constant the repository does not declare (`JSON`);
- CSS, SCSS and HTML: an address on the web and an installed package;
- Swift: a type or a module the repository does not declare (`String`, `Foundation`). Where no `Package.swift` says which files share a module, [some uses of such a type](#languages-that-read-other-files-declarations) are `unfollowed`.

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
- HTML: an address that starts with `/` is followed in a Vite project alone. Anywhere else only the server knows the file, so the use is `unfollowed`.
- CSS and SCSS: an address of a stylesheet is followed where the build tools of the project agree on the file. Where they do not, the use is `ambiguous` or `unfollowed`.
- Shell scripts: `check` names the path of a use from the place where it starts. `"$ROOT/lib/build.sh"` is shown as `lib/build.sh`. The line leads to what the script wrote.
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
| Vue and Svelte | the template and the `<style>` blocks |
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
| CSS and SCSS | a name another sheet gives, such as a class, a variable or a mixin; Tailwind's `@source`; `.sass` and `.less` files, which no reader reads |
| HTML | the scripts and styles written in the page, with their imports ([`uses-not-read`](#uses-not-read)); a style in an attribute; a link to click, such as `<a href>`; `data-src` and the attributes of custom elements |
| Swift | a function, a variable or a member written with a small letter, `NSClassFromString` |
| Shell scripts | a command by its name alone, `eval`, `bash -c`, a file that a command only reads or writes, such as `cat x`, and a function another file declares |

Three of these forms still leave an unresolved use with the reason `unfollowed`, and `check` counts that use. The three are a call of a Rust macro that `#[macro_export]` exports, a Java name that only a module import gives, and the C# nested type of the table.

The Kotlin reader reads a file with syntax errors in spans. A use after an error can then go missing.

## A configuration file a reader cannot read

A reader reads some configuration files to find the file that a use names: `tsconfig.json` and `jsconfig.json` for aliases, `package.json` for workspace packages, `composer.json` for the maps of PHP classes, `compile_commands.json` for include folders, `pnpm-workspace.yaml` for packages, and `Package.swift` for the modules of Swift files. When such a file does not parse, or a `Package.swift` computes the name or the path of a target, the reader goes on without it. Every use that goes through the file is then unresolved. A law that forbids such a use then looks kept.

`lawcheck doctor` reads the uses of the files whose `may_use` list is in force. Its `readers` check prints one line for each configuration file that a reader consulted and could not read. The line names the file. When the parser gives them, the line also names the line and the column of the failure. The check then shows `note`. `doctor` still exits 0. The lines are the same with `--base` and without it. `lawcheck check` prints nothing about the file, and warns only of the Swift files that a `Package.swift` leaves without a module ([uses-not-read](#uses-not-read)). A file that no use needs gets no line.

The check also prints a line for each Swift project whose modules no `Package.swift` names. The line names a file of the project, such as `project.yml`. The names its files declare for one another are unresolved.

An alias written in a form the reader does not follow, such as a variable in `vite.config.ts`, is no file that failed to parse. `doctor` prints no line for it. The uses through that alias are unresolved, as [Forms the readers miss](#forms-the-readers-miss) says.

## uses-not-read

Lawcheck has no reader for some languages, such as Dart. If a file of such a language has a `may_use` list in force, Lawcheck cannot check its uses against the list. It warns with `uses-not-read`, so that it does not show the list as kept:

```text
.lawcheck/law.yaml:4  warning[uses-not-read]  1 file of type domain is not read for uses: 1 .dart
```

Lawcheck gives this warning once per type, at the type's line in the law. In the message, it counts the files by extension, such as `1 .dart`. The warning never fails a run. A waiver cannot drop it. To clear it, narrow the type's `paths` to files with a reader, or give the other files a type without a list. `lawcheck doctor` counts these files in its `readers` check.

Lawcheck reads some files only in part, and gives the same warning for them:

- A Swift file that names a type of the repository, while no `Package.swift` says which files share a module. The list is kept for what Lawcheck can follow, such as an `import` of a module that a `Package.swift` names. To have the rest checked, move the code into a package, and write the name and the path of each target in its `Package.swift` as plain text.
- A page whose own scripts or styles name other files, with an `import` or a `url()`. To have those uses checked, move the script or the style into a file of its own.

```text
.lawcheck/law.yaml:4  warning[uses-not-read]  2 files of type domain name Swift types that are not followed, because no Package.swift says which files share a module
```

Under `--full`, these files are no [debt](concepts.md#debt), because nothing in them breaks the law. The debt line counts them apart, as `debt (not from this change): none, 36 files not read for uses`.

Documents and data files get no warning, and no count holds them. Lawcheck tells them by these endings: `.json`, `.json5`, `.jsonc`, `.jsonl`, `.ndjson`, `.yaml`, `.yml`, `.toml`, `.ini`, `.cfg`, `.conf`, `.properties`, `.csv`, `.tsv`, `.xml`, `.plist`, `.svg`, `.md`, `.markdown`, `.txt`, `.rst`, `.adoc`, `.sql`, `.graphql`, `.gql`, `.lock`, `.snap`, `.map`, `.po` and `.prisma`. The key [`data`](law.md#data) of the law adds your own. Any other ending keeps the warning. So do `.mdx` and `.proto`, because such files name other files.

Lawcheck reads the uses of a file of any size, as long as the run stays within its [memory and time](slow-check.md#the-limits-of-a-run).

## parser-failed

Lawcheck stops the run with `parser-failed` and exit 2 in three cases: it cannot load a grammar, a reader fails on a file, or a file breaks the parser ([parser-failed](codes.md#parser-failed)).

Next: [Waivers](waivers.md)
