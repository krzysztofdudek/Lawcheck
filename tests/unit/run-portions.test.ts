import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { queryObjects } from 'node:v8';
import type { Doors } from '../../dist/app/run.js';
import { rulesTime } from '../../dist/adapters/rule-host/clock.js';
import { KeptTrees } from '../../dist/adapters/readers/kept-trees.js';
import { inPortions, PORTION } from '../../dist/steps/running/portion/texts.js';
import { append, GIT_ENV, inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { inside } from './run-inside.ts';
import { later } from '../harness/time.ts';

type Files = Record<string, string>;

const FULL = ['check', '--full', '--base', 'main'];

async function inPortionsOf<T>(bytes: number, body: () => Promise<T>): Promise<T> {
  const { bytes: shipped } = PORTION;
  PORTION.bytes = bytes;
  try {
    return await body();
  } finally {
    PORTION.bytes = shipped;
  }
}

const EVERY = 1024 * 1024 * 1024;
const ONE = 1;

const law = (types: string, rules: string) => `lawcheck: 0.1.0\nrules:\n${rules}types:\n${types}`;
const why = (...ids: string[]) => ids.map((id) => `  ${id}:\n    why: ${id} holds.\n`).join('');
const many = (count: number, one: (at: number) => [string, string]): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => one(at)));
const pad = (at: number) => String(at).padStart(2, '0');

const TODO = "export function check({ files: [file] }) {\n  return file.lines.flatMap((text, at) => (/TODO/.test(text) ? [{ line: at + 1, message: 'a TODO' }] : []));\n}\n";
const TREES = "export async function check({ files: [file] }) {\n  const { root } = await file.tree();\n  return root === null ? [] : [{ message: `${root.children.length} statements` }];\n}\n";
const USES = "export async function check({ files: [file], repo }) {\n  const { uses } = await file.uses();\n  return (uses ?? []).filter((use) => use.kind === 'file').map((use) => ({ line: use.line, message: `uses ${use.file} of ${use.type} beside ${repo.filesOf('lib').length}` }));\n}\n";

// Every kind of thing a check finds, in ten files of TypeScript, in Java and C#, and in what no reader takes.
const MIXED: Files = {
  '.lawcheck/law.yaml': law(
    '  app:\n    paths: ["app/**"]\n    may_use: [app]\n    rules: [todo, trees, uses, clear]\n  lib:\n    paths: ["lib/**"]\n    rules: [todo]\n',
    `${why('todo', 'trees', 'uses')}  clear:\n    why: Text is clear.\n    companion: .lawcheck/rules/lib/pair.mjs\n`,
  ),
  '.lawcheck/rules/todo.mjs': TODO,
  '.lawcheck/rules/trees.mjs': TREES,
  '.lawcheck/rules/uses.mjs': USES,
  '.lawcheck/rules/clear.md': 'Say what is unclear.\n',
  '.lawcheck/rules/lib/pair.mjs': "export function companion() { return ['docs/page.md']; }\n",
  '.lawcheck/config.yaml': 'reviewer:\n  provider: openai-compatible\n  model: m\n  parallel: 1\n',
  'docs/page.md': 'A page.\n',
  // Before the C# files, so its uses are resolved while the run knows no name of a C# file.
  'app/A.ts': "import { b } from '../lib/b00.js';\nexport const a = b;\n",
  ...many(10, (at) => [`app/a${pad(at)}.ts`, `import { b } from '../lib/b${pad(at)}.js';\nimport gone from './gone${at}.js';\n// lawcheck-waive todo -- the reason of file ${at}\nexport const a = [b, gone]; // TODO\nexport const c = 1; // TODO\n`]),
  ...many(10, (at) => [`lib/b${pad(at)}.ts`, `export const b = ${at};\n// lawcheck-waive todo -- unused ${at}\nexport const c = 1;\n`]),
  ...many(3, (at) => [`app/Shop${at}.java`, `package app;\nimport lib.Price${at};\npublic class Shop${at} { Price${at} price; }\n`]),
  ...many(3, (at) => [`lib/Price${at}.java`, `package lib;\npublic class Price${at} {}\n`]),
  ...many(3, (at) => [`app/Order${at}.cs`, `using Lib;\nnamespace App { public class Order${at} { Tax${at} tax; } }\n`]),
  ...many(3, (at) => [`lib/Tax${at}.cs`, `namespace Lib { public class Tax${at} {} }\n`]),
  'lib/Large.java': `package lib;\npublic class Large {\n  // ${'x'.repeat(530_000)}\n}\n`,
  'app/Wide.java': `package app;\npublic class Wide {\n  // ${'x'.repeat(530_000)}\n}\n`,
  'app/data.json': '{}\n',
  'app/more.json': '{}\n',
};

const passing: Partial<Doors> = { providers: { createProvider: () => ({ keys: [], ready: () => null, fix: () => 'fix it', ask: async () => ({ answer: '{"verdict": "pass", "findings": []}' }) }) } as never };

test('test 1810: files are cut in their order where the next one would pass the size of a portion, a larger file stands alone, no files are one portion, and each portion is let go before the next is read', async () => {
  const sizes: Record<string, number> = { a: 3, b: 5, c: 1, d: 20, e: 4, f: 4, g: 1 };
  const cut = async (names: string) => {
    const told: string[] = [];
    const read = Object.assign((path: string) => Buffer.alloc(sizes[path]!, path), { startsBinary: () => false });
    const files = [...names].map((path) => ({ path, type: null, rules: [] }));
    await inPortions({ record: { step: () => undefined }, source: { read, letGo: () => void told.push('|') } }, files, (portion) => void told.push(portion.map(({ path, text }) => `${path}${text.length}`).join('')));
    return told.join('');
  };
  await inPortionsOf(8, async () => {
    assert.equal(await cut('abcdefg'), 'a3b5|c1|d20|e4f4|g1|');
    assert.equal(await cut('d'), 'd20|');
    assert.equal(await cut(''), '|');
  });
});

// What each command answers of the repository while a portion holds that many bytes.
const answersOf = (repo: string, commands: string[][]) => (bytes: number) => inPortionsOf(bytes, async () => {
  const out: [string, number, string][] = [];
  for (const command of commands) {
    const { code, stdout } = await inside(repo, command, GIT_ENV, passing);
    out.push([command.join(' '), code, stdout]);
  }
  return out;
});

function changedMixed(dir: string): string {
  const repo = newRepository(dir, MIXED);
  append(repo, 'app/a03.ts', '// lawcheck-waive todo -- added here\nexport const d = 1; // TODO\n');
  append(repo, 'lib/b07.ts', '// lawcheck-waive todo -- added there\nexport const d = 1; // TODO\n');
  return repo;
}

test('test 1811: a check says the same of a repository in portions of one file, of a few and of all, as text and as JSON, for every file and for a change', async () => {
  await inTemp(async (dir) => {
    const repo = changedMixed(dir);
    const answers = answersOf(repo, [[...FULL, '--json'], FULL, ['check', '--base', 'main', '--json']]);
    const whole = await answers(EVERY);
    const report = JSON.parse(whole[0]![2]) as { findings: { code: string }[]; unresolved: unknown[]; waivers: { added: boolean }[] };
    const codes = new Set(report.findings.map(({ code }) => code));
    for (const code of ['todo', 'trees', 'uses', 'forbidden-use', 'uses-not-read', 'not-reviewed', 'waiver-unused']) assert.ok(codes.has(code), code);
    assert.ok(report.unresolved.length > 0 && report.waivers.filter(({ added }) => added).length === 2);
    assert.deepEqual(await answers(ONE), whole);
    assert.deepEqual(await answersOf(repo, [[...FULL, '--json']])(300), [whole[0]]);
  });
});

test('test 1820: try, explain --rule and doctor say the same of a repository in portions of one file and of all', async () => {
  await inTemp(async (dir) => {
    const answers = answersOf(changedMixed(dir), [['try', 'todo', '--json'], ['try', 'uses'], ['try', 'clear', 'app/a01.ts', 'app/a02.ts', '--dry-run', '--json'], ['explain', '--rule', 'clear', '--json'], ['doctor', '--base', 'main']]);
    const whole = await answers(EVERY);
    for (const [command, , stdout] of whole) assert.ok(stdout.length > 0, command);
    assert.deepEqual(await answers(ONE), whole);
  });
});

test('test 1812: ten checks in a row, five of them as JSON, give one answer each time while the portions are small', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, MIXED);
    await inPortionsOf(300, async () => {
      for (const command of [FULL, [...FULL, '--json']]) {
        const answers = new Set<string>();
        for (let run = 0; run < 5; run++) answers.add((await inside(repo, command, GIT_ENV)).stdout);
        assert.equal(answers.size, 1, command.join(' '));
      }
    });
  });
});

const crashOn = (...names: string[]) => `export function check({ files: [file] }) {\n  if (${JSON.stringify(names)}.includes(file.path)) throw new Error('broke');\n  return [];\n}\n`;
const plain = (count: number) => many(count, (at) => [`src/f${pad(at)}.ts`, `import { x } from '@/x';\nexport const f = ${at};\n`]);
const oneType = (rules: string) => `  code:\n    paths: ["src/**"]\n    may_use: [code]\n    rules: [${rules}]\n`;

test('test 1813: rules that crash in different portions are each named, once and with the first file they crash on, and before a fault of the uses in an earlier portion', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': law(oneType('first, fine, later'), why('first', 'fine', 'later')),
      '.lawcheck/rules/first.mjs': crashOn('src/f01.ts', 'src/f05.ts'),
      '.lawcheck/rules/fine.mjs': crashOn(),
      '.lawcheck/rules/later.mjs': crashOn('src/f08.ts'),
      'tsconfig.json': '{ "compilerOptions": { "baseUrl": "." } }\n',
      ...plain(10),
    });
    // The settings cannot be read, so the uses fail in the first portion.
    const failing = ({ disk }: Doors): Partial<Doors> => ({
      disk: {
        ...disk,
        onceReader: (root) => {
          const own = disk.onceReader(root);
          const read = (path: string) => {
            if (path === 'tsconfig.json') throw Object.assign(new Error('denied'), { code: 'EACCES' });
            return own(path);
          };
          return Object.assign(read, { startsBinary: own.startsBinary });
        },
      },
    });
    const outOf = (bytes: number) => inPortionsOf(bytes, async () => (await inside(repo, FULL, GIT_ENV, failing)).stdout);
    const whole = await outOf(EVERY);
    assert.deepEqual(whole.split('\n').filter((line) => line.includes('error[')), [
      '.lawcheck/rules/first.mjs  error[rule-crashed]  throws on src/f01.ts: broke',
      '.lawcheck/rules/later.mjs  error[rule-crashed]  throws on src/f08.ts: broke',
    ]);
    assert.equal(await outOf(ONE), whole);
    for (const name of ['first', 'later']) write(repo, `.lawcheck/rules/${name}.mjs`, crashOn());
    const settings = await outOf(ONE);
    assert.match(settings, /^tsconfig\.json {2}error\[file-unreadable\] {2}the file cannot be read \(EACCES\)$/m);
    assert.equal(settings, await outOf(EVERY));
  });
});

test('test 1814: the findings of the rules are counted over every portion, so a run past the limit says the same count and names the same rules', async () => {
  await inTemp(async (dir) => {
    const some = (count: number) => `export function check() { return Array.from({ length: ${count} }, () => ({ message: 'm' })); }\n`;
    const repo = newRepository(dir, { '.lawcheck/law.yaml': law(oneType('many, few'), why('many', 'few')), '.lawcheck/rules/many.mjs': some(60_000), '.lawcheck/rules/few.mjs': some(2), ...plain(4) });
    const outOf = (bytes: number) => inPortionsOf(bytes, async () => inside(repo, FULL, GIT_ENV));
    const whole = await outOf(EVERY);
    assert.equal(whole.code, 2);
    assert.match(whole.stdout, /many\.mjs {2}error\[too-many-findings\] {2}returns 240,000 findings .* and they returned 240,008 with 240,008$/m);
    assert.deepEqual(await outOf(ONE), whole);
  });
});

// What is alive at the start of each portion, told by the files the rules are given there.
function watchedPortions(look: (files: object[]) => void): (doors: Doors) => Partial<Doors> {
  return ({ rules }) => ({
    rules: {
      ...rules,
      open: (limit) => {
        const runners = rules.open(limit);
        return { ...runners, judge: (tasks) => (look([...new Set(tasks.flatMap(({ run }) => run.files))]), runners.judge(tasks)) };
      },
    },
  });
}

const alive = (of: object) => queryObjects(of as never, { format: 'count' }) as unknown as number;

test('test 1815: a run of ten portions never holds the texts or the trees of two', async () => {
  await inTemp(async (dir) => {
    const files = many(20, (at) => [`src/f${pad(at)}.ts`, `export const f = ${at};\n${'// a line of text\n'.repeat(50)}`]);
    const repo = newRepository(dir, { '.lawcheck/law.yaml': law(oneType('trees'), why('trees')), '.lawcheck/rules/trees.mjs': TREES, ...files });
    const size = Object.values(files)[0]!.length;
    const seen: { given: number; texts: number; trees: number }[] = [];
    const before = alive(KeptTrees);
    await inPortionsOf(size * 2 + 10, () => inside(repo, FULL, GIT_ENV, watchedPortions((given) => {
      seen.push({ given: given.length, texts: alive(given[0]!.constructor), trees: alive(KeptTrees) - before });
    })));
    assert.deepEqual(seen, Array.from({ length: 10 }, () => ({ given: 2, texts: 2, trees: 1 })));
  });
});

test('test 1816: what a run keeps of a portion holds no text, so its memory does not grow by the texts of the files it has judged', async () => {
  await inTemp(async (dir) => {
    const line = '// a comment of some length that fills the file with text\n';
    const text = (at: number) => `import gone from './a-module-that-is-not-here-${at}.js';\n// lawcheck-waive todo -- the reason why file number ${at} may do so\nexport const a = gone; // TODO\n${line.repeat(4_000)}`;
    const repo = newRepository(dir, { '.lawcheck/law.yaml': law(oneType('todo, asks'), why('todo', 'asks')), '.lawcheck/rules/todo.mjs': TODO, '.lawcheck/rules/asks.mjs': 'export async function check({ files: [file] }) {\n  await file.uses();\n  return [];\n}\n', ...many(12, (at) => [`src/f${pad(at)}.ts`, text(at)]) });
    const held: number[] = [];
    await inPortionsOf(ONE, () => inside(repo, FULL, GIT_ENV, watchedPortions(() => {
      alive(KeptTrees);
      const { heapUsed, external } = process.memoryUsage();
      held.push(heapUsed + external);
    })));
    assert.equal(held.length, 12);
    const grown = held.at(-1)! - held[1]!;
    // What the run rightly keeps, and Node itself, move this by some hundred kilobytes; the ten texts together are more than two million.
    assert.ok(grown < 5 * text(0).length, `ten portions of ${text(0).length} characters left ${grown} bytes behind`);
  });
});

test('test 1836: the names a run keeps of C# files, and what it keeps to find their uses, hold no text of the files it has judged', async () => {
  await inTemp(async (dir) => {
    const count = 6;
    const size = 300_000;
    const file = (at: number, more: number): [string, string] => {
      const [own, next] = [at, (at + 1) % count].map((one) => `OfWarehouseNumber${one}`);
      return [`src/f${at}.cs`, `global using Shop.${own};\nusing Shop.${next};\nnamespace Shop.${own} { public class Order${own} { Order${next} next; } }\n// ${'x'.repeat(more)}\n`];
    };
    // Not in the function that waits for the run, which would hold every text itself.
    const repositoryOf = (name: string, more: number): string => {
      mkdirSync(join(dir, name));
      return newRepository(join(dir, name), { '.lawcheck/law.yaml': law(oneType('todo'), why('todo')), '.lawcheck/rules/todo.mjs': TODO, ...many(count, (at) => file(at, more)) });
    };
    const heldAtTheLastPortion = async (repo: string, bytes: number) => {
      let held = 0;
      await inPortionsOf(bytes, () => inside(repo, FULL, GIT_ENV, watchedPortions(() => {
        alive(KeptTrees);
        held = process.memoryUsage().heapUsed;
      })));
      return held;
    };
    const [small, large] = [repositoryOf('small', 1), repositoryOf('large', size)];
    // The first run also loads the reader and the grammar, which stay with the process.
    await heldAtTheLastPortion(small, EVERY);
    const grown = -(await heldAtTheLastPortion(small, ONE)) + (await heldAtTheLastPortion(large, ONE));
    // The file of the portion is alive at each look, and the parser holds the last text it read.
    assert.ok(grown < 5 * size, `${count} files of ${size} characters leave ${grown} bytes more in the heap than ${count} small ones`);
  });
});

test('test 1837: a read of TypeScript before the first C# file of the same portion leaves the uses of C# as they are without it', async () => {
  await inTemp(async (dir) => {
    const project = '<Project Sdk="Microsoft.NET.Sdk"></Project>\n';
    // The project of the order has no reference to the one that declares the tax, so its use means a type from outside.
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': law('  page:\n    paths: ["**/*.ts"]\n    rules: [uses]\n  order:\n    paths: ["**/Order.cs"]\n    may_use: [order]\n  tax:\n    paths: ["**/Tax.cs"]\n  lib:\n    paths: ["lib/**"]\n', why('uses')),
      '.lawcheck/rules/uses.mjs': USES,
      'app/page.ts': "import { b } from './other.js';\nexport const a = b;\n",
      'app/other.ts': 'export const b = 1;\n',
      'one/One.csproj': project,
      'one/Order.cs': 'namespace Shop { public class Order { Tax tax; } }\n',
      'two/Two.csproj': project,
      'two/Tax.cs': 'namespace Shop { public class Tax {} }\n',
    });
    const forbidden = async (bytes: number) => inPortionsOf(bytes, async () => {
      const { stdout } = await inside(repo, FULL, GIT_ENV);
      return stdout.split('\n').filter((line) => line.includes('[forbidden-use]'));
    });
    assert.deepEqual(await forbidden(EVERY), []);
    assert.deepEqual(await forbidden(ONE), []);
    write(repo, 'one/One.csproj', project.replace('></', '><ItemGroup><ProjectReference Include="../two/Two.csproj" /></ItemGroup></'));
    assert.equal((await forbidden(EVERY)).length, 1);
  });
});

test('test 1817: the runners stay from one portion to the next, so a check in ten portions starts the programs a check in one starts, and its rules find the paths of the types there', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': law(oneType('names'), why('names')), '.lawcheck/rules/names.mjs': "export function check({ repo }) { return [{ message: String(repo.filesOf('code').length) }]; }\n", ...plain(10) });
    const started = async (bytes: number) => {
      let count = 0;
      const watch = (message: unknown) => {
        const { process: child } = message as { process: ChildProcess };
        later(() => (count += child.spawnargs.some((word) => word.endsWith('runner.js')) ? 1 : 0));
      };
      channel('child_process').subscribe(watch);
      try {
        const { stdout } = await inPortionsOf(bytes, () => inside(repo, [...FULL, '--json'], GIT_ENV));
        assert.equal((JSON.parse(stdout) as { findings: { message: string }[] }).findings.filter(({ message }) => message === '10').length, 10);
      } finally {
        channel('child_process').unsubscribe(watch);
      }
      return count;
    };
    assert.equal(await started(EVERY), 1);
    assert.equal(await started(ONE), 1);
  });
});

test('test 1838: the runners end before the last portion reads its uses, so no idle runner holds its memory beside the reader', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': law(oneType('fine'), why('fine')), '.lawcheck/rules/fine.mjs': crashOn(), ...plain(3) });
    const told: string[] = [];
    const telling = ({ rules, readers }: Doors): Partial<Doors> => ({
      rules: {
        ...rules,
        open: (limit) => {
          const { judge, close } = rules.open(limit);
          return { judge: (tasks) => (told.push('rules'), judge(tasks)), close: () => (told.push('end'), close()) };
        },
      },
      readers: {
        ...readers,
        open: (files) => {
          const reader = readers.open(files);
          return { ...reader, uses: (read) => (told.push('uses'), reader.uses(read)) };
        },
      },
    });
    await inPortionsOf(ONE, () => inside(repo, FULL, GIT_ENV, telling));
    assert.equal(told.join(' '), 'rules uses rules uses rules end uses end');
  });
});

test('test 1818: what the files of a language declare is read once for the run, however many portions need it and whether a rule or may_use asks first', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': law('  app:\n    paths: ["app/**"]\n    may_use: [app]\n    rules: [uses]\n  lib:\n    paths: ["lib/**"]\n', why('uses')),
      '.lawcheck/rules/uses.mjs': USES,
      ...many(6, (at) => [`app/Shop${at}.java`, `package app;\nimport lib.Price${at};\npublic class Shop${at} { Price${at} price; }\n`]),
      ...many(6, (at) => [`lib/Price${at}.java`, `package lib;\npublic class Price${at} {}\n`]),
    });
    const read: string[] = [];
    const counting = ({ disk }: Doors): Partial<Doors> => ({
      disk: {
        ...disk,
        onceReader: (root) => {
          const own = disk.onceReader(root);
          return Object.assign((path: string) => (read.push(path), own(path)), { startsBinary: own.startsBinary });
        },
      },
    });
    const { stdout } = await inPortionsOf(ONE, () => inside(repo, FULL, GIT_ENV, counting));
    assert.equal(stdout.split('\n').filter((line) => line.includes('warning[forbidden-use]')).length, 6, stdout);
    const times = (path: string) => read.filter((one) => one === path).length;
    // Once for its names, once at the cut before its portion and once with its portion.
    for (const path of read.filter((one) => one.endsWith('.java'))) assert.ok(times(path) <= 3, `${path} is read ${times(path)} times`);
  });
});

test('test 1819: the 600 seconds of the script rules count while rules run and stand still between two portions', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const time = rulesTime();
  const rules = (ms: number) => time.during(async () => t.mock.timers.tick(ms));
  await rules(400_000);
  t.mock.timers.tick(500_000);
  assert.equal(time.signal.aborted, false);
  await rules(199_999);
  assert.equal(time.signal.aborted, false);
  await rules(1);
  assert.equal(time.signal.aborted, true);
});

const KIND = "export function check({ files: [file] }) {\n  return [{ message: `a lib: ${file.is('lib')}, at {amount}`, amount: file.path.length }];\n}\n";

test('test 1839: file.is() and amount answer in every portion, also in the portions after the first', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': law('  lib:\n    paths: ["lib/**"]\n    types:\n      money:\n        paths: ["lib/money/**"]\n        rules: [kind]\n', why('kind')),
      '.lawcheck/rules/kind.mjs': KIND,
      ...many(3, (at) => [`lib/money/m${pad(at)}.ts`, `export const m = ${at};\n`]),
    });
    const answers = answersOf(repo, [[...FULL, '--json']]);
    const one = await answers(ONE);
    const findings = (JSON.parse(one[0]![2]) as { findings: { message: string; amount: number }[] }).findings;
    assert.deepEqual(findings.map(({ message, amount }) => [message, amount]), Array.from({ length: 3 }, () => ['a lib: true, at 16', 16]));
    assert.deepEqual(one, await answers(EVERY));
  });
});
