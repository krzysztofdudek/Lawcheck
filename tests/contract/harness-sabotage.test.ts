import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../harness/tool.ts';
import { count, findTest, readEntries, sabotage } from '../sabotage/run.ts';
import type { Entry, Tools } from '../sabotage/run.ts';
import { inTemp } from './harness-bench.ts';
import { GIT_ENV } from '../acceptance/helpers.ts';
import { changedSince, said } from '../sabotage/changed.ts';

const LIST = join(ROOT, 'tests', 'sabotage', 'list.json');

const ENTRY = { id: 'one', promise: 'test 1', file: 'src/a.ts', find: 'v = 1', replace: 'v = 2', killedBy: 'test 7: a' };

test('test 1003: tests/sabotage/list.json reads as entries with every field, each finds its text once in its file and names a test that exists', () => {
  const entries = readEntries(readFileSync(LIST, 'utf8'));
  assert.ok(entries.length > 0);
  const problems: string[] = [];
  for (const entry of entries) {
    const text = readFileSync(join(ROOT, entry.file), 'utf8');
    if (count(text, entry.find) !== 1) problems.push(`${entry.id}: its find text occurs ${count(text, entry.find)} times in ${entry.file}, not once`);
    if (findTest(ROOT, entry.killedBy) === null) problems.push(`${entry.id}: no test is named '${entry.killedBy}'`);
  }
  assert.deepEqual(problems, []);
});

test('test 1701: a test held by a nightly file and by another file is taken from the other one', async () => {
  await inTemp(async (dir) => {
    mkdirSync(join(dir, 'tests'));
    const body = "import { test } from 'node:test';\ntest('test 7: a', () => {});\n";
    for (const file of ['a.nightly.test.ts', 'a.test.ts', 'b.nightly.test.ts']) writeFileSync(join(dir, 'tests', file), body);
    writeFileSync(join(dir, 'tests', 'c.nightly.test.ts'), body.replace('test 7: a', 'test 8: b'));
    assert.equal(findTest(dir, 'test 7: a'), 'tests/a.test.ts');
    assert.equal(findTest(dir, 'test 8: b'), 'tests/c.nightly.test.ts');
  });
});

test('test 1003: the list is refused when it is no array, holds an empty field, uses an id twice or replaces a text with itself', () => {
  const refused = (value: unknown, message: RegExp) => assert.throws(() => readEntries(JSON.stringify(value)), message);
  refused({}, /not a JSON array/);
  refused([{ ...ENTRY, replace: '' }], /entry 1 has no replace/);
  refused([{ ...ENTRY, find: undefined }], /entry 1 has no find/);
  refused([ENTRY, { ...ENTRY, replace: 'v = 3' }], /used twice/);
  refused([{ ...ENTRY, replace: 'v = 1' }], /replaces its text with itself/);
  assert.equal(readEntries(JSON.stringify([ENTRY])).length, 1);
});

test('test 1003: after a break is undone the sabotage run builds the unbroken code again before it runs the baseline of the next entry', async () => {
  await inTemp(async (dir) => {
    const root = join(dir, 'repo');
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'tests'), { recursive: true });
    writeFileSync(join(root, 'src', 'a.ts'), 'export const v = 1;\n');
    writeFileSync(join(root, 'tests', 'a.test.ts'), "import { test } from 'node:test';\ntest('test 7: a', () => {});\ntest('test 8: b', () => {});\n");
    let built = '';
    const builds: string[] = [];
    const tools: Tools = {
      copyWorkingTree: (from, to) => cpSync(from, to, { recursive: true }),
      linkShared: () => undefined,
      build: (at) => {
        built = readFileSync(join(at, 'src', 'a.ts'), 'utf8');
        builds.push(built.trim());
        return { ok: true, output: '' };
      },
      runTests: () => {
        const state = built === 'export const v = 1;\n' ? 'ok' : 'not ok';
        return { tap: `${state} 1 - test 7: a\n${state} 2 - test 8: b\n`, status: 0 };
      },
    };
    const entries: Entry[] = [ENTRY, { ...ENTRY, id: 'two', replace: 'v = 3', killedBy: 'test 8: b' }];
    const outcomes = sabotage(root, entries, () => undefined, tools);
    assert.deepEqual(outcomes.map((o) => `${o.entry.id} ${o.result}`), ['one killed', 'two killed']);
    assert.deepEqual(builds, ['export const v = 1;', 'export const v = 2;', 'export const v = 1;', 'export const v = 3;']);
  });
});

const CHANGING: Entry[] = [
  { id: 'a', promise: 'test 7', file: 'src/a.ts', find: 'v = 1', replace: 'v = 2', killedBy: 'test 7: a' },
  { id: 'b', promise: 'test 8', file: 'src/b.ts', find: 'v = 1', replace: 'v = 2', killedBy: 'test 8: b' },
  { id: 'made', promise: 'I-made-1', file: 'src/b.ts', find: 'v = 1', replace: 'v = 3', killedBy: 'I-made-1: any value' },
];

// A repository with a base commit: two tests, a helper of the first one with a file it starts, and a test of the property kind.
async function changing(change: (put: (path: string, text: string) => void, root: string) => void): Promise<{ run: string[]; line: string }> {
  let out = { run: [] as string[], line: '' };
  await inTemp(async (dir) => {
    const put = (path: string, text: string) => {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    const written = (name: string, more = '') => `import { test } from 'node:test';\n${more}test('${name}', () => {});\n`;
    put('src/a.ts', 'export const v = 1;\n');
    put('src/b.ts', 'export const v = 1;\n');
    put('src/c.ts', 'export const v = 1;\n');
    put('tests/a.test.ts', written('test 7: a', "import './help/one.ts';\n"));
    put('tests/help/one.ts', "export const planted = new URL('./planted.mjs', import.meta.url);\n");
    put('tests/help/planted.mjs', '\n');
    put('tests/b.test.ts', written('test 8: b'));
    put('tests/c.test.ts', `import { test } from 'node:test';\nfor (const id of [1]) test(\`I-made-\${id}: any value\`, () => {});\n`);
    put('tests/harness/tool.ts', '\n');
    put('package-lock.json', '{}\n');
    put('list.json', JSON.stringify(CHANGING));
    for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'base']]) execFileSync('git', args, { cwd: dir, env: GIT_ENV });
    change(put, dir);
    const entries = readEntries(readFileSync(join(dir, 'list.json'), 'utf8'));
    const chosen = changedSince({ root: dir, base: 'main', list: 'list.json', findTest }, entries);
    out = { run: chosen.run.map((entry) => entry.id), line: said(chosen, 'main') };
  });
  return out;
}

const runs = async (change: Parameters<typeof changing>[0]) => (await changing(change)).run;

test('test 2250: a changed file of an entry runs the entries of that file and no other', async () => {
  assert.deepEqual(await runs((put) => put('src/a.ts', 'export const v = 1; // changed\n')), ['a']);
  assert.deepEqual(await runs((put) => put('src/b.ts', 'export const v = 1; // changed\n')), ['b', 'made']);
});

test('test 2251: a changed test runs the entries it kills, also one of the property kind, which names its test by a pattern', async () => {
  assert.deepEqual(await runs((put) => put('tests/b.test.ts', "import { test } from 'node:test';\ntest('test 8: b', () => {}); // changed\n")), ['b']);
  assert.deepEqual(await runs((put) => put('tests/c.test.ts', "import { test } from 'node:test';\nfor (const id of [1, 2]) test(`I-made-${id}: any value`, () => {});\n")), ['made']);
});

test('test 2252: a changed or removed file that a test reaches through its imports runs the entries of that test', async () => {
  assert.deepEqual(await runs((put) => put('tests/help/one.ts', "export const planted = new URL('./planted.mjs', import.meta.url); // changed\n")), ['a']);
  assert.deepEqual(await runs((put) => put('tests/help/planted.mjs', '// changed\n')), ['a']);
  assert.deepEqual(await runs((_put, root) => rmSync(join(root, 'tests/help/planted.mjs'))), ['a']);
});

test('test 2253: a changed entry and a new one run, and no other', async () => {
  const added = { ...CHANGING[0]!, id: 'new', replace: 'v = 4' };
  assert.deepEqual(await runs((put) => put('list.json', JSON.stringify([CHANGING[0], { ...CHANGING[1], replace: 'v = 5' }, CHANGING[2], added]))), ['b', 'new']);
});

test('test 2254: a changed harness, lock file or tsconfig runs every entry and names the file', async () => {
  for (const path of ['tests/harness/tool.ts', 'package-lock.json', 'tsconfig.json']) {
    const { run, line } = await changing((put) => put(path, '{ "changed": true }\n'));
    assert.deepEqual(run, ['a', 'b', 'made'], path);
    assert.equal(line, `sabotage: all 3 entries run, since ${path} differs from main and every entry stands on it`);
  }
});

test('test 2255: an unrelated change runs no entry and says how many it left out and why', async () => {
  const { run, line } = await changing((put) => {
    put('src/c.ts', 'export const v = 2;\n');
    put('README.md', 'new\n');
  });
  assert.deepEqual(run, []);
  assert.equal(line, 'sabotage: 0 of 3 entries run, 3 left out, since neither their file, their entry, their test nor a file it imports from tests/ differs from main');
});

test('test 2256: tests/sabotage/run.ts --changed with nothing to run says so and exits 0 before anything is built', async () => {
  await inTemp(async (dir) => {
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, 'tests', 'a.test.ts'), "import { test } from 'node:test';\ntest('test 7: a', () => {});\n");
    writeFileSync(join(dir, 'list.json'), JSON.stringify([CHANGING[0]]));
    for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'base']]) execFileSync('git', args, { cwd: dir, env: GIT_ENV });
    const ran = spawnSync(process.execPath, [join(ROOT, 'tests', 'sabotage', 'run.ts'), '--root', dir, '--list', join(dir, 'list.json'), '--changed', 'main'], { encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, /^sabotage: 0 of 1 entries run, 1 left out, .*\nsabotage: PASS  nothing to run\n$/);
  });
});
