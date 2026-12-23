import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { appendFileSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { lookAt, readAsSeen } from '../../dist/adapters/disk/read-file.js';
import type { Doors } from '../../dist/app/run.js';
import { FileChanged } from '../../dist/core/report/errors.js';
import { append, GIT_ENV, inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { inside } from './run-inside.ts';

const lawOf = (types: string, rules = '') => `lawcheck: 0.1.0\n${rules === '' ? '' : `rules:\n${rules}`}types:\n${types}`;
const CODE = '  code:\n    paths: ["src/**"]\n';
const CHECK = ['check', '--base', 'main'];

interface Seen {
  // The files whose first bytes the run asked for, and those it asked for whole, each time it asked.
  looked: string[];
  read: string[];
  whole: string[];
}

// The disk of a run, which counts what the run asks for. before is told of each read of a whole file and which read of that file it is, and can answer it in place of the disk.
function counting(seen: Seen, before: (path: string, time: number) => unknown = () => undefined): (doors: Doors) => Partial<Doors> {
  return ({ disk }) => ({
    disk: {
      ...disk,
      readWhole: (full, path) => (seen.whole.push(path), disk.readWhole(full, path)),
      onceReader: (root) => {
        const own = disk.onceReader(root);
        const read = (path: string) => {
          seen.read.push(path);
          const given = before(path, seen.read.filter((one) => one === path).length);
          return given instanceof Uint8Array ? given : own(path);
        };
        return Object.assign(read, { startsBinary: (path: string) => (seen.looked.push(path), own.startsBinary(path)) });
      },
    },
  });
}

const nothing = (): Seen => ({ looked: [], read: [], whole: [] });

const PROJECT = {
  '.lawcheck/law.yaml': lawOf(`${CODE}    may_use: [code]\n    rules: [no-foo]\n  made:\n    paths: ["gen/**"]\n    content: "^// made"\n`, '  no-foo:\n    why: The word foo is not used here.\n'),
  '.lawcheck/rules/no-foo.mjs': "export async function check({ files: [file] }) {\n  await file.tree();\n  await file.uses();\n  return file.lines.flatMap((text, index) => (text.includes('foo') ? [{ line: index + 1, message: 'holds foo' }] : []));\n}\n",
  'tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }\n',
  'src/a.ts': "import { b } from './b.js';\nimport { c } from '@/c';\nexport const a = [b, c];\n",
  'src/b.ts': 'export const b = 1;\n',
  'src/c.ts': 'export const c = 1;\n',
  'src/d.ts': "import { a } from './a.js';\nexport const d = a;\n",
  'docs/page.md': 'A page.\n',
};

test('test 1656: a check of one TypeScript file asks the disk for the whole text of that file and of the settings its uses go through and of no other file, and a check of every file for the text of each once', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, PROJECT);
    append(repo, 'src/a.ts', "export const foo = 1;\nimport page from '../docs/page.md';\n");
    const one = nothing();
    const result = await inside(repo, CHECK, GIT_ENV, counting(one));
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /^src\/a\.ts:4 {2}error\[no-foo\] {2}holds foo$/m);
    assert.match(result.stdout, /^src\/a\.ts:5 {2}error\[forbidden-use\] {2}code may not use docs\/page\.md, which has no type; its may_use is \[code\]$/m);
    assert.deepEqual([...new Set(one.read)].sort(), ['src/a.ts', 'tsconfig.json']);
    assert.equal(one.read.filter((path) => path === 'src/a.ts').length, 1);
    assert.deepEqual(one.whole, ['.lawcheck/law.yaml']);
    for (const path of ['src/b.ts', 'src/c.ts', 'src/d.ts', 'docs/page.md']) assert.ok(one.looked.includes(path), path);
    const all = nothing();
    await inside(repo, [...CHECK, '--full'], GIT_ENV, counting(all));
    assert.deepEqual(all.read.filter((path) => path.startsWith('src/')).sort(), ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']);
  });
});

test('test 1657: a file is read whole for its type only where a type on its way has a content pattern', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { ...PROJECT, 'gen/one.ts': '// made\n', 'gen/two.ts': '// by hand\n' });
    append(repo, 'src/b.ts', 'export const more = 1;\n');
    const seen = nothing();
    const result = await inside(repo, CHECK, GIT_ENV, counting(seen));
    assert.equal(result.stdout, 'lawcheck: PASS  1 changed file (against main)\n');
    assert.deepEqual([...new Set(seen.read)].sort(), ['gen/one.ts', 'gen/two.ts', 'src/b.ts']);
  });
});

const REVIEWED = {
  '.lawcheck/law.yaml': lawOf(`${CODE}    rules: [clear]\n  docs:\n    paths: ["docs/**"]\n`, '  clear:\n    why: Text is clear.\n    companion: .lawcheck/rules/lib/pair.mjs\n'),
  '.lawcheck/rules/clear.md': 'Say what is unclear.\n',
  '.lawcheck/rules/lib/pair.mjs': "export function companion({ file }) { return [file.path.replace('src/', 'docs/')]; }\n",
  '.lawcheck/config.yaml': 'reviewer:\n  provider: openai-compatible\n  model: m\n  parallel: 1\n',
  'src/a.ts': 'export const a = 1;\n',
  'src/b.ts': 'export const b = 1;\n',
  'src/c.ts': 'export const c = 1;\n',
  'docs/a.ts': 'About a.\n',
  'docs/b.ts': 'About b.\n',
  'docs/c.ts': 'About c.\n',
};

const JAVA = {
  '.lawcheck/law.yaml': lawOf('  app:\n    paths: ["app/**"]\n    may_use: [app]\n  lib:\n    paths: ["lib/**"]\n'),
  'app/Shop.java': 'package app;\nimport lib.Price;\npublic class Shop { Price price; }\n',
  'lib/Price.java': 'package lib;\npublic class Price {}\n',
};

const reviewer: Partial<Doors> = { providers: { createProvider: () => ({ keys: [], ready: () => null, fix: () => 'fix it', ask: async () => ({ answer: '{"verdict": "pass", "findings": []}' }) }) } as never };

interface Place {
  what: string;
  files: Record<string, string>;
  changed: string;
  argv?: string[];
  // The file another program writes, and before which read of it.
  path: string;
  time: number;
  calls?: number;
}

const withSettings = { ...PROJECT, '.lawcheck/law.yaml': `${PROJECT['.lawcheck/law.yaml']}  settings:\n    paths: ["*.json"]\n` };

// No may_use, so the rule alone reaches the settings, and what it is told of them decides the run.
const forTheRule = { ...withSettings, '.lawcheck/law.yaml': withSettings['.lawcheck/law.yaml'].replace('    may_use: [code]\n', '') };

const PLACES: Place[] = [
  { what: 'the text that gives the type', files: { ...PROJECT, 'gen/one.ts': '// made\n' }, changed: 'src/b.ts', path: 'gen/one.ts', time: 1 },
  { what: 'the text to judge', files: PROJECT, changed: 'src/a.ts', path: 'src/a.ts', time: 1 },
  { what: 'the settings of the uses a rule asks for', files: forTheRule, changed: 'src/a.ts', path: 'tsconfig.json', time: 1 },
  { what: 'the settings of the uses may_use judges', files: { ...withSettings, '.lawcheck/rules/no-foo.mjs': 'export function check() { return []; }\n' }, changed: 'src/a.ts', path: 'tsconfig.json', time: 1 },
  { what: 'the names a file declares', files: JAVA, changed: 'app/Shop.java', path: 'lib/Price.java', time: 1 },
  { what: 'a companion file', files: REVIEWED, changed: 'src/a.ts', path: 'docs/a.ts', time: 1 },
  { what: 'the judged file in its prompt', files: REVIEWED, changed: 'src/a.ts', argv: [...CHECK, '--review'], path: 'src/a.ts', time: 2, calls: 0 },
  { what: 'a companion file in a prompt', files: REVIEWED, changed: 'src/a.ts', argv: [...CHECK, '--review'], path: 'docs/a.ts', time: 2, calls: 0 },
  { what: 'the prompt of the second review', files: REVIEWED, changed: 'src/a.ts', argv: ['check', '--full', '--review', '--base', 'main'], path: 'src/b.ts', time: 2, calls: 1 },
  { what: 'a file to try a rule on', files: PROJECT, changed: 'src/a.ts', argv: ['try', 'no-foo', 'src/b.ts'], path: 'src/b.ts', time: 1 },
  { what: 'the prompt of a reviewer rule that is tried', files: REVIEWED, changed: 'src/a.ts', argv: ['try', 'clear', 'src/b.ts'], path: 'src/b.ts', time: 2, calls: 0 },
  { what: 'a file whose verdict explain counts', files: REVIEWED, changed: 'src/a.ts', argv: ['explain', '--rule', 'clear'], path: 'src/b.ts', time: 1 },
];

const WAYS: [string, (full: string) => void][] = [
  ['another text', (full) => appendFileSync(full, '\n')],
  ['the same text written again', (full) => utimesSync(full, new Date(0), new Date(0))],
  ['a file that is gone', (full) => rmSync(full)],
];

function ended({ path, argv = CHECK, calls = 0 }: Place): string {
  return [
    `lawcheck: ERROR  1 error${calls === 0 ? '' : `, ${calls} reviewer call${calls === 1 ? '' : 's'}`}`,
    '',
    `${path}  error[file-changed]  the file changed while the run read it`,
    '  why:  findings over two versions of a file hold for neither',
    '',
    `next: run lawcheck ${argv[0]} again once nothing writes to ${path}`,
    '',
  ].join('\n');
}

for (const place of PLACES) {
  test(`test 1658: a file that changes between two looks ends the run with its name: ${place.what}`, async () => {
    for (const [way, change] of WAYS) {
      await inTemp(async (dir) => {
        const repo = newRepository(dir, place.files);
        append(repo, place.changed, '\n');
        const seen = nothing();
        const written = (path: string, time: number) => {
          if (path === place.path && time === place.time) change(join(repo, path));
        };
        const result = await inside(repo, place.argv ?? CHECK, GIT_ENV, (doors) => ({ ...reviewer, ...counting(seen, written)(doors) }));
        assert.deepEqual({ code: result.code, stdout: result.stdout }, { code: 2, stdout: ended(place) }, way);
      });
    }
  });
}

test('test 1659: doctor names the file that changed in the row of the readers, and a review answered before another file changed keeps its pass', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, PROJECT);
    const result = await inside(repo, ['doctor', '--base', 'main'], GIT_ENV, counting(nothing(), (path) => path === 'src/c.ts' && appendFileSync(join(repo, path), '\n')));
    assert.equal(result.code, 2);
    assert.match(result.stdout, /^fail {2}readers {2}src\/c\.ts {2}the file changed while the run read it\n {2}next: run lawcheck doctor again once nothing writes to src\/c\.ts$/m);
  });
  await inTemp(async (dir) => {
    const repo = newRepository(dir, REVIEWED);
    const written = (path: string, time: number) => path === 'src/b.ts' && time === 2 && appendFileSync(join(repo, path), '\n');
    await inside(repo, ['check', '--full', '--review', '--base', 'main'], GIT_ENV, (doors) => ({ ...reviewer, ...counting(nothing(), written)(doors) }));
    assert.equal(readFileSync(join(repo, '.lawcheck/verdicts'), 'utf8').split('\n').filter((line) => line.endsWith(' clear')).length, 1);
  });
});

test('test 1658: another text of the same size under the old time of its content is a change, and so is a write in the middle of a read', async () => {
  await inTemp(async (dir) => {
    const full = join(dir, 'a.ts');
    const changed = (error: unknown) => error instanceof FileChanged && error.path === 'a.ts';
    writeFileSync(full, 'one\n');
    const { atime, mtime } = statSync(full);
    utimesSync(full, atime, mtime);
    const first = lookAt(full, 'a.ts');
    assert.equal(Buffer.from(readAsSeen(full, 'a.ts', first)).toString(), 'one\n');
    await new Promise((done) => setTimeout(done, 50));
    writeFileSync(full, 'two\n');
    utimesSync(full, atime, mtime);
    assert.throws(() => readAsSeen(full, 'a.ts', first), changed);

    const second = lookAt(full, 'a.ts');
    const { readSync } = fs;
    let writes = 0;
    fs.readSync = ((...args: Parameters<typeof readSync>) => {
      if (writes++ === 0) appendFileSync(full, 'three\n');
      return readSync(...args);
    }) as typeof readSync;
    syncBuiltinESMExports();
    try {
      assert.throws(() => readAsSeen(full, 'a.ts', second), changed);
    } finally {
      fs.readSync = readSync;
      syncBuiltinESMExports();
    }
    assert.ok(writes > 0);
  });
});

// The disk gives another text of the same size and says nothing of a change, as one whose clock did not tick between the two writes.
test('test 1662: a review is not asked about a text that changed without a sign from the disk, so no pass is kept for a text the reviewer never saw, whether the judged file or its companion changed', async () => {
  const cases: [string, string, string][] = [
    ['src/a.ts', 'export const a = 1;\n', 'export const a = 2;\n'],
    ['docs/a.ts', 'About a.\n', 'About b.\n'],
  ];
  for (const [path, first, then] of cases) {
    await inTemp(async (dir) => {
      const repo = newRepository(dir, REVIEWED);
      append(repo, 'src/a.ts', '\n');
      const text = path === 'src/a.ts' ? `${then}\n` : then;
      assert.equal(readFileSync(join(repo, path), 'utf8').length, text.length, first);
      const asked: string[] = [];
      const counted = { providers: { createProvider: () => ({ keys: [], ready: () => null, fix: () => 'fix it', ask: async (prompt: string) => (asked.push(prompt), { answer: '{"verdict": "pass", "findings": []}' }) }) } as never };
      const silent = (one: string, time: number) => (one === path && time === 2 ? Buffer.from(text) : undefined);
      const result = await inside(repo, [...CHECK, '--review'], GIT_ENV, (doors) => ({ ...counted, ...counting(nothing(), silent)(doors) }));
      assert.equal(result.code, 2, result.stdout);
      assert.match(result.stdout, /^src\/a\.ts {2}error\[file-changed\] {2}the file, or one that goes into its prompt \(docs\/a\.ts\), changed while the run read it$/m);
      assert.match(result.stdout, /^next: run lawcheck check again once nothing writes to src\/a\.ts$/m);
      assert.deepEqual(asked, [], path);
      const after = await inside(repo, CHECK, GIT_ENV);
      assert.match(after.stdout, /^src\/a\.ts {2}error\[not-reviewed\]/m, path);
    });
  }
});

test('test 1663: what the reader cache keeps of a file is what the text its entry is named after declares, so a text that changes between two reads leaves no wrong entry', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { ...JAVA, 'app/Shop.java': 'package app;\npublic class Shop {}\n' });
    // The use is new, so no text of the base is judged for it and read beside those of today.
    write(repo, 'app/Shop.java', JAVA['app/Shop.java']);
    const other = JAVA['lib/Price.java'].replace('Price', 'Prize');
    // Each read but the first gets another text, so a second read would name the entry after one text and fill it from the other.
    const later = (path: string, time: number) => (path === 'lib/Price.java' && time > 1 ? Buffer.from(other) : undefined);
    const forbidden = /^app\/Shop\.java:\d+ {2}error\[forbidden-use\] {2}app may not use lib \(lib\/Price\.java\); its may_use is \[app\]$/m;
    const seen = nothing();
    assert.match((await inside(repo, CHECK, GIT_ENV, counting(seen, later))).stdout, forbidden);
    assert.equal(seen.read.filter((path) => path === 'lib/Price.java').length, 1);
    assert.match((await inside(repo, CHECK, GIT_ENV)).stdout, forbidden);
  });
});
