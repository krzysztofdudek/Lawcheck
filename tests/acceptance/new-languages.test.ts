import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, findingLines, git, lawcheck } from './helpers.ts';
import { onBranch, put } from './old-findings-shared.ts';
import type { Files } from './old-findings-shared.ts';

const LAW_PATH = '.lawcheck/law.yaml';
const lawOf = (ui = '') => `lawcheck: 0.1.0\ntypes:\n  ui:\n    paths: ["ui/**"]\n${ui}    may_use: [ui, shared]\n  data:\n    paths: ["data/**"]\n  shared:\n    paths: ["shared/**"]\n`;
const BASE: Files = { [LAW_PATH]: lawOf() };
const MAY_USE = 'its may_use is [ui, shared]';

const both = (path: string, text: string): Files => ({ [`data/${path}`]: text, [`shared/${path}`]: text });

interface Use {
  files: Files;
  // The first line of the file uses shared, which the list allows, and the second uses data.
  text: string;
  at: string;
  to: string;
}

const SCRIPT = 'ui/start.sh';
const HERE = '$(dirname "$0")';
const USES: Record<string, Use> = {
  css: { files: both('base.css', 'p {}\n'), at: 'ui/page.css', to: 'data/base.css', text: '@import "../shared/base.css";\n@import url(../data/base.css);\n' },
  scss: { files: both('_mixins.scss', '$gap: 1px;\n'), at: 'ui/page.scss', to: 'data/_mixins.scss', text: '@use "../shared/mixins";\n@use "../data/mixins" as rows;\n' },
  html: { files: both('page.js', 'start();\n'), at: 'ui/index.html', to: 'data/page.js', text: '<script src="../shared/page.js"></script>\n<script src="../data/page.js"></script>\n' },
  bash: { files: both('run.sh', 'echo run\n'), at: SCRIPT, to: 'data/run.sh', text: `. "${HERE}/../shared/run.sh"\nbash "${HERE}/../data/run.sh"\n` },
  zsh: { files: both('run.zsh', 'echo run\n'), at: 'ui/start.zsh', to: 'data/run.zsh', text: `source "${HERE}/../shared/run.zsh"\nsource "${HERE}/../data/run.zsh"\n` },
  swift: {
    files: {
      'Package.swift': '// swift-tools-version:5.9\nimport PackageDescription\nlet package = Package(name: "Shop", targets: [.target(name: "Shop", path: ".", exclude: ["Package.swift"])])\n',
      'data/Store.swift': 'struct Store {}\n',
      'shared/Money.swift': 'struct Money {}\n',
    },
    at: 'ui/Order.swift',
    to: 'data/Store.swift',
    text: 'func price(_ money: Money) {}\nfunc save(_ store: Store) {}\n',
  },
};

for (const [language, { files, text, at, to }] of Object.entries(USES)) {
  test(`test 2330: a file read as ${language} gets a forbidden-use for a use its list forbids, and nothing for one it allows`, async () => {
    await onBranch({ ...BASE, ...files }, async (repo) => {
      const allowed = `${text.split('\n')[0]}\n`;
      put(repo, { [at]: allowed });
      const passes = await check(repo);
      assert.equal(passes.stdout, 'lawcheck: PASS  1 changed file (against main)\n');
      put(repo, { [at]: text });
      const fails = await check(repo);
      assert.deepEqual(findingLines(fails.stdout), [`${at}:2  error[forbidden-use]  ui may not use data (${to}); ${MAY_USE}`]);
      assert.equal(fails.code, 1);
      assert.match((await lawcheck(repo, ['explain', at])).stdout, new RegExp(`^  uses:  read as ${language}$`, 'm'));
    });
  });
}

const SWIFT = USES.swift!;

test('test 2331: a Swift type is found in the file that declares it, over several files and through an extension, with the reader cache and without it', async () => {
  const files = { ...BASE, ...SWIFT.files, 'data/Store+Row.swift': 'extension Store {\n  struct Row {}\n}\n', 'shared/Shelf.swift': 'typealias Shelf = Money\n' };
  await onBranch(files, async (repo) => {
    put(repo, { 'ui/List.swift': 'struct List {\n  let shelf: Shelf\n  let row: Store.Row\n  let name: String\n}\n' });
    const found = [
      `ui/List.swift:3  error[forbidden-use]  ui may not use data (data/Store.swift); ${MAY_USE}`,
      `ui/List.swift:3  error[forbidden-use]  ui may not use data (data/Store+Row.swift); ${MAY_USE}`,
    ];
    const cold = await check(repo);
    assert.deepEqual(findingLines(cold.stdout), found);
    assert.doesNotMatch(cold.stdout, /unresolved/);
    assert.equal((await check(repo)).stdout, cold.stdout);
    git(repo, 'mv', 'data/Store.swift', 'shared/Store.swift');
    assert.deepEqual(findingLines((await check(repo)).stdout), found.slice(1));
  });
});

test('test 2332: a script whose name has no ending is read in the shell its type names', async () => {
  for (const language of ['bash', 'zsh']) {
    await onBranch({ [LAW_PATH]: lawOf(`    language: ${language}\n`), ...USES.bash!.files }, async (repo) => {
      put(repo, { 'ui/deploy': USES.bash!.text });
      const run = await check(repo);
      assert.deepEqual(findingLines(run.stdout), [`ui/deploy:2  error[forbidden-use]  ui may not use data (data/run.sh); ${MAY_USE}`]);
      assert.match((await lawcheck(repo, ['explain', 'ui/deploy'])).stdout, new RegExp(`^  uses:  read as ${language}, the language of the type ui$`, 'm'));
    });
  }
});

const unresolvedOf = async (repo: string): Promise<string[]> => {
  const { unresolved } = JSON.parse((await check(repo, '--json')).stdout) as { unresolved: { file: string; line: number; what: string; answer: string; reason: string | null }[] };
  return unresolved.map(({ file, line, what, answer, reason }) => `${file}:${line} ${reason === null ? answer : `${answer} ${reason}`} ${what}`);
};

test('test 2333: new URL uses the very file it names, a folder there is no use, a missing file is unresolved, and an import with a scheme lies outside', async () => {
  await onBranch({ ...BASE, 'data/rows.json': '{}\n', 'data/worker.ts': 'export {};\n', 'shared/a.js': '1;\n' }, async (repo) => {
    put(repo, {
      'ui/urls.ts': [
        "import { readFileSync } from 'node:fs';",
        "import 'bun:test';",
        "export const folder = new URL('../data/', import.meta.url);",
        "export const above = new URL('..', import.meta.url);",
        "export const rows = new URL('../data/rows.json', import.meta.url);",
        "export const built = new URL('../data/worker.js', import.meta.url);",
        "export const shared = new URL('../shared/a.js', import.meta.url);",
        'export const read = () => readFileSync(rows);',
        '',
      ].join('\n'),
    });
    assert.deepEqual(findingLines((await check(repo)).stdout), [`ui/urls.ts:5  error[forbidden-use]  ui may not use data (data/rows.json); ${MAY_USE}`]);
    assert.deepEqual(await unresolvedOf(repo), ['ui/urls.ts:6 none unfollowed ../data/worker.js']);
  });
});

test('test 2334: an Angular component uses the template and the stylesheets it names, and one that is missing is unresolved', async () => {
  await onBranch({ ...BASE, 'data/card.css': 'p {}\n', 'shared/card.html': '<p></p>\n' }, async (repo) => {
    put(repo, { 'ui/card.ts': "@Component({\n  templateUrl: '../shared/card.html',\n  styleUrls: ['../data/card.css', './gone.css'],\n})\nexport class Card {}\n" });
    assert.deepEqual(findingLines((await check(repo)).stdout), [`ui/card.ts:3  error[forbidden-use]  ui may not use data (data/card.css); ${MAY_USE}`]);
    assert.deepEqual(await unresolvedOf(repo), ['ui/card.ts:3 none unfollowed ./gone.css']);
  });
});

test('test 2335: a path of a script that fits several files is a forbidden-use only when the list forbids each of them', async () => {
  const text = '. "$ROOT/lib/run.sh"\n';
  await onBranch({ ...BASE, 'data/a/lib/run.sh': 'echo\n', 'data/b/lib/run.sh': 'echo\n', 'data/b/lib/one.sh': 'echo\n', 'shared/lib/one.sh': 'echo\n' }, async (repo) => {
    put(repo, { [SCRIPT]: `${text}. "$ROOT/lib/one.sh"\n./configure\n` });
    assert.deepEqual(findingLines((await check(repo)).stdout), [
      `${SCRIPT}:1  error[forbidden-use]  ui may not use lib/run.sh, which names one of data/a/lib/run.sh (data) and data/b/lib/run.sh (data); ${MAY_USE}`,
    ]);
    assert.deepEqual(await unresolvedOf(repo), [`${SCRIPT}:1 ambiguous lib/run.sh`, `${SCRIPT}:2 ambiguous lib/one.sh`, `${SCRIPT}:3 none unfollowed configure`]);
  });
});

const BROKEN: Record<string, string> = {
  css: 'p { color: \n@media (',
  scss: '.a { @include b(\n',
  html: '<div <p\n<!-- ',
  bash: 'if true; then\n  echo "',
  zsh: 'for f (a) {\n  echo "',
  swift: 'struct Cut { let b: = \nfunc',
};

test('test 2336: a file of each of these languages that does not parse still gives the uses above the mistake, and ends no run', async () => {
  for (const [language, { files, text, at, to }] of Object.entries(USES)) {
    await onBranch({ ...BASE, ...files }, async (repo) => {
      put(repo, { [at]: `${text}${BROKEN[language]}` });
      const run = await check(repo);
      assert.equal(run.code, 1, run.stdout);
      assert.deepEqual(findingLines(run.stdout), [`${at}:2  error[forbidden-use]  ui may not use data (${to}); ${MAY_USE}`], language);
    });
  }
});

const HOSTILE: Files = {
  'ui/a.css': 'a{'.repeat(16_384),
  'ui/b.css': '('.repeat(32_768),
  'ui/c.scss': 'a{'.repeat(16_384),
  'ui/d.html': '<a '.repeat(10_000),
  'ui/e.html': '<div>'.repeat(6_000),
  'ui/f.sh': '('.repeat(32_768),
  'ui/g.sh': '$('.repeat(16_384),
  'ui/h.zsh': '{ '.repeat(16_384),
};

test('test 2337: 32 KB of open brackets or tags in a stylesheet, a page or a script are read to the end', async () => {
  await onBranch(BASE, async (repo) => {
    put(repo, HOSTILE);
    assert.match((await check(repo)).stdout, /^lawcheck: PASS  8 changed files \(against main\)/);
  });
});

const readersLine = (stdout: string): string[] => {
  const lines = stdout.split('\n');
  const at = lines.findIndex((line) => /^\w+ {2}readers {2}/.test(line));
  return lines.slice(at, at + 3);
};

test('test 2338: doctor names the Swift project whose modules no Package.swift gives, and the Package.swift that computes a target', async () => {
  const { 'Package.swift': manifest, ...sources } = SWIFT.files;
  await onBranch({ ...BASE, ...sources, 'project.yml': 'name: Shop\n' }, async (repo) => {
    put(repo, { [SWIFT.at]: SWIFT.text });
    assert.match((await check(repo)).stdout, /^lawcheck: PASS  1 changed file \(against main\), 2 unresolved uses\n/);
    const run = await lawcheck(repo, ['doctor']);
    const [row, detail, next] = readersLine(run.stdout);
    assert.equal(row, 'note  readers  uses are read in 1 file: swift 1; the 18 grammars load; the modules of 1 Swift project are not known, so the names that its files declare for one another are not followed');
    assert.match(detail!, /^ {2}project\.yml: /);
    assert.equal(next, '  next: lawcheck docs languages');
    assert.equal(run.code, 0);
  });
  await onBranch({ ...BASE, ...sources, 'Package.swift': manifest!.replace('name: "Shop", path', 'name: "Sh" + tail, path') }, async (repo) => {
    put(repo, { [SWIFT.at]: SWIFT.text });
    const [row, detail, next] = readersLine((await lawcheck(repo, ['doctor'])).stdout);
    assert.match(row!, /; 1 configuration file could not be read, so the uses that go through it are not followed$/);
    assert.match(detail!, /^ {2}Package\.swift/);
    assert.equal(next, '  next: write each name and path in Package.swift as plain text, then run lawcheck doctor again');
  });
});
