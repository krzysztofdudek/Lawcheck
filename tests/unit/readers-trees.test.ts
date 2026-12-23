import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { availableToSize, cores, memoryTotal, runnerLimit, spare } from '../../dist/adapters/machine/capacity.js';
import { askPoolToEnd, progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { lastStep } from '../../dist/protocol/progress-layout.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import { record } from '../../dist/thread.js';
import { inTemp } from '../acceptance/helpers.ts';
import { enc, ruleReads } from './readers-shared.ts';
import { looked } from '../harness/time.ts';

function countingParses(failFirst: string | null = null) {
  const parsed: string[] = [];
  let failures = failFirst === null ? 0 : 1;
  const runes = {
    ...RUNES,
    createHost: (dir: string) => {
      const host = RUNES.createHost(dir);
      return {
        getParser: (extension: string) => host.getParser(extension),
        newParser: () => host.newParser(),
        withParsedFile: <T>(path: string, content: string, fn: (tree: any) => T | Promise<T>, language?: string): Promise<T> => {
          parsed.push(path);
          if (path === failFirst && failures-- > 0) return Promise.reject(new Error('parse broke'));
          return host.withParsedFile(path, content, fn, language);
        },
      };
    },
  };
  return { parsed, runes };
}

const TREE_TEXTS: Record<string, string> = { 'a.ts': 'export const a = 1;\n', 'b.ts': 'export function b(x: number) {\n  return x + 1;\n}\n', 'c.py': 'def c():\n    return 3\n' };

function treeReads(runes: typeof RUNES, treeBytes?: number) {
  const paths = Object.keys(TREE_TEXTS);
  return ruleReads({ root: '/nowhere', files: paths, bytes: (path) => enc.encode(TREE_TEXTS[path]!), ownerOf: () => 'owner', typeOf: () => null, ...(treeBytes === undefined ? {} : { treeBytes }) }, runes);
}

async function freshTree(path: string, text: string): Promise<unknown> {
  return treeReads(RUNES)([])('tree', { path, text });
}

test('test 1395: every rule of a run that asks for the tree of a file gets the tree a fresh parse gives, and the file is parsed once in the run', async () => {
  const { parsed, runes } = countingParses();
  const reads = treeReads(runes as typeof RUNES);
  const files = Object.entries(TREE_TEXTS).map(([path, text]) => ({ path, text }));
  const rules = ['one', 'two', 'three'].map((rule) => reads(files, `the script rule ${rule}`));
  const together = await Promise.all(rules.flatMap((serve) => files.map((file) => serve('tree', file))));
  const later = await Promise.all(files.map((file) => reads(files, 'the script rule four')('tree', file)));
  assert.deepEqual(parsed.sort(), ['a.ts', 'b.ts', 'c.py']);
  const fresh = await Promise.all(files.map((file) => freshTree(file.path, file.text)));
  for (const [at, answer] of [...together, ...later].entries()) assert.deepEqual(answer, fresh[at % files.length]);
  assert.notDeepEqual(fresh[0], fresh[1]);
  assert.deepEqual((fresh as any[]).map((answer) => answer.language), ['typescript', 'typescript', 'python']);
});

test('test 1395: a tree is given only for its own path and its own text, so the same path with another text is parsed again and gets the tree of that text', async () => {
  const { parsed, runes } = countingParses();
  const reads = treeReads(runes as typeof RUNES);
  const serve = reads([], 'the script rule one');
  const first = await serve('tree', { path: 'a.ts', text: TREE_TEXTS['a.ts']! });
  const other = await serve('tree', { path: 'a.ts', text: TREE_TEXTS['b.ts']! });
  const again = await serve('tree', { path: 'a.ts', text: TREE_TEXTS['a.ts']! });
  const sameText = await serve('tree', { path: 'b.ts', text: TREE_TEXTS['a.ts']! });
  assert.deepEqual(parsed, ['a.ts', 'a.ts', 'b.ts']);
  assert.deepEqual(first, await freshTree('a.ts', TREE_TEXTS['a.ts']!));
  assert.deepEqual(other, await freshTree('a.ts', TREE_TEXTS['b.ts']!));
  assert.notDeepEqual(other, first);
  assert.deepEqual(again, first);
  assert.deepEqual(sameText, first);
});

test('test 1395: the trees a run keeps stay within their bound, and a tree past it is parsed for each rule that asks and is still the tree of its file', async () => {
  const one = ((await freshTree('a.ts', TREE_TEXTS['a.ts']!)) as any).tree.nodes.byteLength as number;
  const { parsed, runes } = countingParses();
  const reads = treeReads(runes as typeof RUNES, one);
  const a = { path: 'a.ts', text: TREE_TEXTS['a.ts']! };
  const b = { path: 'b.ts', text: TREE_TEXTS['b.ts']! };
  const answers: unknown[] = [];
  for (const rule of ['one', 'two', 'three']) for (const file of [a, b]) answers.push(await reads([a, b], `the script rule ${rule}`)('tree', file));
  assert.deepEqual(parsed, ['a.ts', 'b.ts', 'b.ts', 'b.ts']);
  const fresh = [await freshTree(a.path, a.text), await freshTree(b.path, b.text)];
  for (const [at, answer] of answers.entries()) assert.deepEqual(answer, fresh[at % 2]);

  const none = countingParses();
  const unkept = treeReads(none.runes as typeof RUNES, 0)([], 'the script rule one');
  assert.deepEqual([await unkept('tree', a), await unkept('tree', a)], [fresh[0], fresh[0]]);
  assert.deepEqual(none.parsed, ['a.ts', 'a.ts']);
});

test('test 1395: a parse that failed is not kept, so the next rule that asks has the file parsed again', async () => {
  const { parsed, runes } = countingParses('a.ts');
  const reads = treeReads(runes as typeof RUNES);
  const a = { path: 'a.ts', text: TREE_TEXTS['a.ts']! };
  assert.deepEqual(await reads([a], 'the script rule one')('tree', a), { language: 'typescript', tree: null, absent: 'reader-failed' });
  assert.deepEqual(await reads([a], 'the script rule two')('tree', a), await freshTree(a.path, a.text));
  assert.deepEqual(await reads([a], 'the script rule three')('tree', a), await freshTree(a.path, a.text));
  assert.deepEqual(parsed, ['a.ts', 'a.ts']);
});

function manyTexts(count: number): { path: string; text: string }[] {
  return Array.from({ length: count }, (_, at) => ({ path: `src/f${String(at).padStart(2, '0')}.ts`, text: `export function f${at}(x: number) {\n  return [x, ${at}].map((y) => y + ${at});\n}\n`.repeat(1 + (at % 3)) }));
}

async function treesAlone(files: { path: string; text: string }[]): Promise<unknown[]> {
  const serve = pooledReads(files, 1)([]);
  const out: unknown[] = [];
  for (const file of files) out.push(await serve('tree', file));
  return out;
}

function pooledReads(files: { path: string; text: string }[], threads: number, treeBytes?: number) {
  return ruleReads({ root: '/nowhere', files: files.map((file) => file.path), bytes: () => enc.encode(''), ownerOf: () => 'owner', typeOf: () => null, threads, ...(treeBytes === undefined ? {} : { treeBytes }) });
}

test('test 1399: the trees a pool of threads parses for the rules of a run are the trees the tool parses one file at a time, for every rule and in any order of asking', async () => {
  const files = manyTexts(40);
  const alone = await treesAlone(files);
  assert.equal(new Set(alone.map((answer) => JSON.stringify([...(answer as any).tree.nodes]))).size > 1, true);
  for (const threads of [2, 4]) {
    const reads = pooledReads(files, threads);
    const forward = reads(files, 'the script rule one');
    const backward = reads(files, 'the script rule two');
    const got = await Promise.all([...files.map((file) => forward('tree', file)), ...[...files].reverse().map((file) => backward('tree', file))]);
    assert.deepEqual(got.slice(0, 40), alone, `${threads} threads, in order`);
    assert.deepEqual(got.slice(40).reverse(), alone, `${threads} threads, from the last file`);
    assert.deepEqual(await reads(files, 'the script rule three')('tree', files[7]!), alone[7]);
  }
});

test('test 1399: when the kept trees have reached their bound, the pool still gives each rule the tree of its own file', async () => {
  const files = manyTexts(24);
  const alone = await treesAlone(files);
  const reads = pooledReads(files, 3, (alone[0] as any).tree.nodes.byteLength * 2);
  for (const rule of ['one', 'two']) {
    const serve = reads(files, `the script rule ${rule}`);
    for (const [at, file] of files.entries()) assert.deepEqual(await serve('tree', file), alone[at], `${rule} ${file.path}`);
  }
});

test('test 1399: the thread that watches the run asks a working pool to end, and every file then gets its tree from the tool itself, under the step that names it', async () => {
  const buffer = progressBuffer();
  record.attach(buffer);
  assert.equal(askPoolToEnd(buffer), 'none');
  const files = manyTexts(40);
  const alone = await treesAlone(files);
  const reads = pooledReads(files, 2);
  const serve = reads(files, 'the script rule one');
  const asked = files.map((file) => serve('tree', file));
  assert.equal(askPoolToEnd(buffer), 'asked');
  assert.equal(askPoolToEnd(buffer), 'ending');
  assert.deepEqual(await Promise.all(asked), alone);
  assert.equal(askPoolToEnd(buffer), 'none');
  assert.match(lastStep(buffer).what, /^reading the tree of src\/f\d\d\.ts for the script rule one$/);
  const later = manyTexts(41).slice(40);
  assert.deepEqual(await reads(later, 'the script rule two')('tree', later[0]!), await pooledReads(later, 1)(later)('tree', later[0]!));
});

test('test 1399: a run uses as many processors as Node counts, or fewer where a cgroup gives it a smaller share of processor time, and never fewer than one', () => {
  assert.deepEqual(
    [cores(14, null), cores(14, 'max 100000\n'), cores(14, '100000 100000\n'), cores(14, '250000 100000\n'), cores(2, '800000 100000\n'), cores(14, '5000 100000'), cores(14, '-1 100000'), cores(14, 'nonsense'), cores(0, null)],
    [14, 14, 1, 3, 2, 1, 14, 14, 1],
  );
});

test('test 1399: asked by the thread that watches, a run gives back the trees it keeps, and from then on parses a file again for each rule that asks, with the same tree', async () => {
  const buffer = progressBuffer();
  record.attach(buffer);
  const { parsed, runes } = countingParses();
  const reads = treeReads(runes as typeof RUNES);
  const a = { path: 'a.ts', text: TREE_TEXTS['a.ts']! };
  const first = await reads([a], 'the script rule one')('tree', a);
  assert.deepEqual(await reads([a], 'the script rule two')('tree', a), first);
  assert.deepEqual(parsed, ['a.ts']);
  assert.equal(askPoolToEnd(buffer), 'asked');
  await looked(() => askPoolToEnd(buffer) === 'none', 5_000);
  assert.equal(askPoolToEnd(buffer), 'none');
  assert.deepEqual(await reads([a], 'the script rule three')('tree', a), first);
  assert.deepEqual(await reads([a], 'the script rule four')('tree', a), first);
  assert.deepEqual(parsed, ['a.ts', 'a.ts', 'a.ts']);
  assert.equal(askPoolToEnd(buffer), 'none');
});

test('test 1399: a run counts as its memory the limit of its cgroup where that is less than the machine, and spends on runners, threads and kept trees only what the system can give beyond twice the reserve', () => {
  const MiB = 1024 * 1024;
  assert.deepEqual([memoryTotal(32768 * MiB, 0), memoryTotal(32768 * MiB, 800 * MiB), memoryTotal(4096 * MiB, 2 ** 62)], [32768 * MiB, 800 * MiB, 4096 * MiB]);
  assert.deepEqual([spare(null), spare(1000 * MiB), spare(256 * MiB), spare(100 * MiB)], [Infinity, 744 * MiB, 0, 0]);
  assert.deepEqual([runnerLimit(8, Infinity), runnerLimit(8, 744 * MiB), runnerLimit(8, 0), runnerLimit(2, 4096 * MiB), runnerLimit(8, 1600 * MiB)], [8, 2, 1, 2, 5]);
});

test('test 1421: a run in a container whose page cache fills most of its limit, as after a checkout and an install, sizes its runners, threads and kept trees as it would with the cache empty', () => {
  const MiB = 1024 * 1024;
  const GiB = 1024 * MiB;
  const warm = ['anon 11534336', 'file 1020264448', 'shmem 0', 'inactive_file 1004535808', 'active_file 15728640', 'slab_reclaimable 0', ''].join('\n');
  const cold = ['anon 11534336', 'file 92274688', 'shmem 0', 'inactive_file 92274688', 'active_file 0', 'slab_reclaimable 0', ''].join('\n');
  const sized = (left: number, stat: string) => {
    const room = spare(availableToSize('linux', left, stat, 28 * GiB));
    return [runnerLimit(4, room), Math.min(4, Math.floor(room / 4 / (96 * MiB))), Math.floor(room / 4 / MiB)];
  };
  assert.deepEqual(sized(416 * MiB, warm), sized(1301 * MiB, cold));
  assert.deepEqual(sized(416 * MiB, warm), [3, 2, 283]);
  assert.equal(availableToSize('linux', 416 * MiB, warm, 600 * MiB), 600 * MiB);
  assert.equal(availableToSize('linux', 416 * MiB, null, 28 * GiB), 416 * MiB);
  assert.equal(availableToSize('win32', 416 * MiB, warm, 28 * GiB), 416 * MiB);
  assert.equal(availableToSize('darwin', 416 * MiB, warm, 28 * GiB), null);
});

test('test 2284: a process ends by itself while the threads of its pool wait, also when each of them wrote to its standard error, of which nothing is shown', async () => {
  await inTemp(async (dir) => {
    const [hook, script, wrote] = ['hook.mjs', 'reads.mjs', 'wrote.txt'].map((name) => join(dir, name)) as [string, string, string];
    writeFileSync(hook, `import { appendFileSync } from 'node:fs';\nimport { isMainThread } from 'node:worker_threads';\nif (!isMainThread) { process.stderr.write('a line\\n'); appendFileSync(${JSON.stringify(wrote)}, 'x'); }\n`);
    const at = (path: string) => JSON.stringify(new URL(`../../dist/${path}`, import.meta.url).href);
    writeFileSync(script, `import { ParsePool } from ${at('adapters/readers/parse-pool.js')};
import { GRAMMARS } from ${at('adapters/own-files/package.js')};
const pool = new ParsePool({ grammarDir: GRAMMARS, size: 2, heap: 192 * 1024 * 1024, record: { alive() {} }, onStart() {} });
const answers = await Promise.all(['a.ts', 'b.ts'].map((path) => pool.parse({ path, content: 'export const a = 1;', tree: true })));
console.log(answers.filter(({ tree }) => tree !== null).length, pool.hasThreads);
`);
    // Killed at the limit where the threads hold it.
    const child = spawn(process.execPath, ['--import', pathToFileURL(hook).href, script], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL' });
    const said = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr'] as const) child[stream].on('data', (text: Buffer) => { said[stream] += text; });
    const [code, signal] = await once(child, 'close');
    assert.deepEqual({ code, signal, ...said }, { code: 0, signal: null, stdout: '2 true\n', stderr: '' });
    assert.equal(readFileSync(wrote, 'utf8'), 'xx');
  });
});
