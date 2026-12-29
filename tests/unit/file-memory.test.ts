import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import { readWhole } from '../../dist/adapters/disk/read-file.js';
import { availableNow, limitedAbove, memoryTotal, runnerLimit } from '../../dist/adapters/machine/capacity.js';
import { progressBuffer, StepRecord } from '../../dist/adapters/machine/step-record.js';
import { GRAMMARS } from '../../dist/adapters/own-files/package.js';
import { OwnThread } from '../../dist/adapters/readers/own-thread.js';
import { openReader } from '../../dist/adapters/readers/rule-reads.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import { FileTooLarge, heapFull, parserFull, Stop, tooManyNodes } from '../../dist/core/report/errors.js';
import { memoryCase, OWN_FILE_BYTES, PORTION_BYTES, runBound } from '../../dist/core/report/limits.js';
import { mayWait, MemoryReads, watchMemory } from '../../dist/watches.js';
import { inTemp, newRepository } from '../acceptance/helpers.ts';
import { later } from '../harness/time.ts';
import { file, filesOf, HELD, noTree, record, rules, withThreeRules } from './runner-bench.ts';

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;
const SRC = 'src/a.ts';

test('test 1930: the longer the longest file, the fewer runners judge at once, by the memory there is, and one alone past 1 MiB', () => {
  const room = 6.5 * GiB;
  assert.deepEqual([0, 0.25, 0.5, 1].map((size) => runnerLimit(8, room, size * MiB)), [8, 8, 8, 4]);
  assert.deepEqual([0, 0.25, 0.5, 1].map((size) => runnerLimit(8, 1.75 * GiB, size * MiB)), [5, 3, 2, 1]);
  assert.deepEqual([runnerLimit(8, Infinity, MiB), runnerLimit(8, Infinity, MiB + 1)], [8, 1]);
});

test('test 1931: a run leaves 256 MiB of a small container beside itself, and never holds less than half of it', () => {
  assert.deepEqual([256, 512, 1024, 1536, 1792, 7168].map((total) => runBound(total * MiB) / MiB), [128, 256, 768, 1280, 1536, 1536]);
});

test('test 1932: the file a rule is judging has its name in the error when the system lost the memory to it, though the runner holds it', () => {
  const read = { rss: 200 * MiB, stepGrowth: 10 * MiB, available: 100 * MiB, total: GiB };
  assert.equal(memoryCase({ ...read, systemLoss: 193 * MiB }), 'system-file');
  assert.equal(memoryCase({ ...read, systemLoss: 192 * MiB }), 'system');
  assert.equal(memoryCase({ ...read, systemLoss: null }), 'system');
  assert.equal(memoryCase({ ...read, rss: 800 * MiB, systemLoss: 700 * MiB }), 'run');
});

test('test 1933: a run that asked for memory back waits for it 3 seconds, and not at all once the system has less than 64 MiB left', () => {
  const asked = { waited: 100, grown: 0, available: GiB };
  assert.equal(mayWait(asked), true);
  assert.equal(mayWait({ ...asked, available: null }), true);
  assert.equal(mayWait({ ...asked, available: 64 * MiB }), true);
  assert.equal(mayWait({ ...asked, available: 64 * MiB - 1 }), false);
  assert.equal(mayWait({ ...asked, waited: 3_000 }), false);
  assert.equal(mayWait({ ...asked, grown: 64 * MiB + 1 }), false);
});

test('test 1934: the limit of a cgroup above the process\'s own holds for the run too', () => {
  const files: Record<string, string> = { '/a/b/memory.max': 'max\n', '/a/memory.max': `${600 * MiB}\n`, '/a/b/c/memory.max': '1\n' };
  const above = limitedAbove('/a/b/c', (file) => files[file.replaceAll('\\', '/')] ?? null);
  assert.deepEqual(above.map(({ limit }) => limit), [600 * MiB]);
  assert.deepEqual([memoryTotal(4 * GiB, 0, above), memoryTotal(4 * GiB, 500 * MiB, above), memoryTotal(512 * MiB, 2 ** 62, above)], [600 * MiB, 500 * MiB, 512 * MiB]);
  assert.deepEqual(limitedAbove('/', () => '1'), []);
});

const LARGE = { path: SRC, text: `/*${'x'.repeat(PORTION_BYTES)}*/\n` };
const VIEW = { language: 'typescript', parsePath: SRC, content: LARGE.text };
const ASKER = 'the script rule no-todo';

function largeReader(steps: StepRecord): ReturnType<typeof openReader> {
  const bytes = Object.assign(() => Buffer.from(LARGE.text), { startsBinary: () => false });
  return openReader({ root: '/nowhere', files: [SRC], bytes, ownerOf: () => 'app', typeOf: () => 'app', record: steps });
}

// What the three reads of a large file give when its thread ends so.
async function endedBy(end: (worker: Worker) => void): Promise<{ tree: unknown; ruleUses: unknown; uses: unknown }> {
  const onWorker = (worker: Worker) => later(() => end(worker));
  process.on('worker', onWorker);
  record.attach(progressBuffer());
  const of = (read: Promise<unknown>) => read.catch((error: unknown) => (error instanceof Stop ? error.errors : error));
  try {
    const tree = await of(largeReader(record).serve([LARGE], ASKER)('tree', LARGE));
    const ruleUses = await of(largeReader(record).serve([LARGE], ASKER)('uses', LARGE));
    const uses = await of(largeReader(record).uses([{ path: SRC, view: VIEW }]));
    return { tree, ruleUses, uses };
  } finally {
    process.off('worker', onWorker);
  }
}

test('test 1935: a large file whose thread runs out of memory ends the run with its name, and no rule is told that its tree or its uses are absent', async () => {
  const full = Object.assign(new Error('Worker terminated due to reaching memory limit: JS heap out of memory'), { code: 'ERR_WORKER_OUT_OF_MEMORY' });
  const { tree, ruleUses, uses } = await endedBy((worker) => worker.emit('error', full));
  assert.deepEqual(tree, [heapFull(`reading the tree of ${SRC} for ${ASKER}`, SRC)]);
  assert.deepEqual(ruleUses, [heapFull(`reading the uses of ${SRC} for ${ASKER}`, SRC)]);
  assert.deepEqual(uses, [heapFull(`reading the uses of ${SRC}`, SRC)]);
  const { code, file, message, next } = heapFull(`reading the uses of ${SRC}`, SRC);
  assert.deepEqual([code, file, message], ['memory-too-large', SRC, `the run passed the memory Node gives its JavaScript while reading the uses of ${SRC}`]);
  assert.equal(next, `give Node more memory (NODE_OPTIONS=--max-old-space-size), or ask the user to leave ${SRC} out of the types whose may_use is in force, then run lawcheck check again`);
});

test('test 2282: the thread of a large file has at most 24 MiB for young objects, since one collection that moves more than the 16 MiB Node adds at the end of its heap ends the whole run by a signal', async () => {
  const given: (number | undefined)[] = [];
  await endedBy((worker) => {
    given.push(worker.resourceLimits?.maxYoungGenerationSizeMb);
    void worker.terminate();
  });
  assert.deepEqual(given, [24, 24, 24]);
});

test('test 1936: a large file whose thread fails, or ends without an answer, has no tree and no uses, and never an empty list of uses', async () => {
  const absent = (cause: string) => ({
    tree: { language: 'typescript', tree: null, absent: 'reader-failed' },
    ruleUses: { uses: null, absent: 'reader-failed' },
    uses: `the typescript reader fails on this file: ${cause}`,
  });
  const given = async (end: (worker: Worker) => void) => {
    const { uses, ...rest } = await endedBy(end);
    return { ...rest, uses: (uses as { error?: { message: string } }).error?.message };
  };
  assert.deepEqual(await given((worker) => void worker.terminate()), absent('the thread ended without an answer'));
  assert.deepEqual(await given((worker) => worker.emit('error', new Error('no grammar'))), absent('no grammar'));
  const own = new OwnThread({ grammarDir: '/nowhere', record, makeRoom: async () => undefined });
  const wanted = { file: SRC, language: 'typescript', uses: true, declarations: false };
  const { tree, uses, failed } = await own.read({ what: 'reading', file: SRC, view: VIEW, tree: false, wanted });
  assert.deepEqual([tree, uses, typeof failed], [null, undefined, 'string']);
});

test('test 2146: a parser that ran out of its own memory ends the run with the name of the file, in a thread and in the command, and no rule is told that the file has no tree', async () => {
  const { tree, ruleUses, uses } = await endedBy((worker) => worker.emit('message', { id: 0, tree: null, failed: 'aborted', parserFull: true }));
  assert.deepEqual(tree, [parserFull(`reading the tree of ${SRC} for ${ASKER}`, SRC)]);
  assert.deepEqual(ruleUses, [parserFull(`reading the uses of ${SRC} for ${ASKER}`, SRC)]);
  assert.deepEqual(uses, [parserFull(`reading the uses of ${SRC}`, SRC)]);
  const small = { path: SRC, text: 'export const a = 1;\n' };
  const aborts = async () => {
    throw Object.assign(new Error('the tree-sitter runtime aborted'), { code: 'ERUNTIMEABORTED' });
  };
  const runes = { ...RUNES, createHost: (dir: string) => ({ ...RUNES.createHost(dir), withParsedFile: aborts }) };
  const bytes = Object.assign(() => Buffer.from(small.text), { startsBinary: () => false });
  const reader = () => openReader({ root: '/nowhere', files: [SRC], bytes, ownerOf: () => 'app', typeOf: () => 'app', record }, runes as never);
  const errorsOf = (read: Promise<unknown>) => read.then(() => null, (error: unknown) => (error instanceof Stop ? error.errors : error));
  assert.deepEqual(await errorsOf(reader().serve([small], ASKER)('tree', small)), [parserFull(`reading the tree of ${SRC} for ${ASKER}`, SRC)]);
  assert.deepEqual(await errorsOf(reader().serve([small], ASKER)('uses', small)), [parserFull(`reading the uses of ${SRC} for ${ASKER}`, SRC)]);
  const { message, next } = parserFull(`reading the uses of ${SRC}`, SRC);
  assert.equal(message, `the parser reached the 2048 MiB of memory it can use while reading the uses of ${SRC}`);
  assert.equal(next, `ask the user to leave ${SRC} out of the types whose may_use is in force, then run lawcheck check again`);
});

test('test 2763: a parser that broke without running out of memory is parser-failed, in a thread and in the command, and never memory-too-large', async () => {
  const told = (errors: unknown) => (errors as { code: string; message: string }[]).map(({ code, message }) => [code, message]);
  const broke = (what: string) => [['parser-failed', `the parser broke while ${what}, and can read no file after that`]];
  const { tree, uses } = await endedBy((worker) => worker.emit('message', { id: 0, tree: null, failed: 'trapped', parserBroke: true }));
  assert.deepEqual([told(tree), told(uses)], [broke(`reading the tree of ${SRC} for ${ASKER}`), broke(`reading the uses of ${SRC}`)]);
  const small = { path: SRC, text: 'export const a = 1;\n' };
  const trapped = async () => {
    throw Object.assign(new Error('the tree-sitter runtime aborted'), { code: 'ERUNTIMEABORTED', cause: new Error('memory access out of bounds') });
  };
  const runes = { ...RUNES, createHost: (dir: string) => ({ ...RUNES.createHost(dir), withParsedFile: trapped }) };
  const bytes = Object.assign(() => Buffer.from(small.text), { startsBinary: () => false });
  const reader = openReader({ root: '/nowhere', files: [SRC], bytes, ownerOf: () => 'app', typeOf: () => 'app', record }, runes as never);
  const error = await reader.serve([small], ASKER)('tree', small).then(() => null, (stop: unknown) => (stop instanceof Stop ? stop.errors : stop));
  assert.deepEqual(told(error), broke(`reading the tree of ${SRC} for ${ASKER}`));
});

test('test 1937: the step that resolves the uses of a large file has its name', async () => {
  const steps: string[] = [];
  const told = new StepRecord();
  mock.method(told, 'step', (what: string, file = '') => void steps.push(`${what}|${file}`));
  await largeReader(told).uses([{ path: SRC, view: VIEW }]);
  assert.ok(steps.includes(`resolving the uses|${SRC}`), steps.join('\n'));
});

test('test 1938: a file that grows past its limit while it is read is file-too-large and is never read in part', async () => {
  await inTemp(async (dir) => {
    const full = join(dir, 'verdicts');
    fs.writeFileSync(full, 'x'.repeat(OWN_FILE_BYTES + 1));
    const real = fs.fstatSync;
    mock.method(fs, 'fstatSync', (...args: Parameters<typeof real>) => Object.assign(real(...args) as object, { size: 5n }));
    syncBuiltinESMExports();
    try {
      assert.throws(() => readWhole(full, 'verdicts'), (error: unknown) => error instanceof FileTooLarge && error.most === OWN_FILE_BYTES);
      fs.truncateSync(full, OWN_FILE_BYTES);
      assert.equal(readWhole(full, 'verdicts').length, OWN_FILE_BYTES);
    } finally {
      mock.restoreAll();
      syncBuiltinESMExports();
    }
  });
});

test('test 1939: a file over 1 MiB whose tree the rules ask for is judged by one runner that ends after it, and only its step has the name of its file', async () => {
  await withThreeRules(`await file.tree(); ${HELD}`, async ({ judgedBy, steps }) => {
    const before = await judgedBy('x'.repeat(MiB), noTree);
    assert.deepEqual([...new Set(steps.splice(0))], ['']);
    const heavy = await judgedBy('x'.repeat(MiB + 1), noTree);
    assert.deepEqual([...new Set(steps.splice(0))], ['a.ts']);
    const after = await judgedBy('x', noTree);
    assert.ok(before.size > 1, 'the rules of a shorter file share the runners');
    assert.equal(heavy.size, 1);
    assert.equal(new Set([...before, ...heavy, ...after]).size, before.size + after.size);
  });
});

test('test 2125: a command whose JavaScript runs out of memory names the file that took it, though the memory is given back before the end is told', (t) => {
  const progress = progressBuffer();
  const steps = new StepRecord();
  steps.attach(progress);
  let rss = 200 * MiB;
  t.mock.method(process.memoryUsage, 'rss', () => rss);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const ending = { writing: false, fail: (item: { message: string }) => assert.fail(item.message) };
  const heapError = watchMemory(progress, ending as unknown as Parameters<typeof watchMemory>[1], 'check');
  const reads = (at: number) => {
    rss = at;
    t.mock.timers.tick(5);
  };
  steps.step(`reading the uses of ${SRC}`, SRC);
  const quarter = runBound(memoryTotal()) / 4;
  for (const at of [200 * MiB, 200 * MiB + quarter + MiB, 210 * MiB]) reads(at);
  assert.equal(heapError().file, SRC);
  steps.step('reading the uses of src/b.ts', 'src/b.ts');
  for (const at of [210 * MiB, 220 * MiB]) reads(at);
  assert.equal(heapError().file, null);
});

test('test 2127: the memory left is never more than a cgroup above the process has left', () => {
  assert.equal(availableNow('linux', [{ folder: '/no/such/cgroup', limit: MiB }]), MiB);
});

// What two rules that ask for a tree of this many nodes give in one runner while the system has this much memory left: the process each ran in, or the error that ended the run.
async function judgedWith(nodes: number, left: number): Promise<{ pids: Set<unknown> } | { errors: unknown }> {
  const tree = { types: ['a'], fields: [], nodes: new Int32Array(nodes * 8) };
  const rule = 'export async function check({ files: [file] }) { await file.tree(); return [{ message: String(process.pid) }]; }\n';
  return inTemp(async (dir) => {
    const root = newRepository(dir, { '.lawcheck/rules/one.mjs': rule, '.lawcheck/rules/two.mjs': rule });
    mock.method(process, 'availableMemory', () => left);
    mock.method(os, 'freemem', () => left);
    syncBuiltinESMExports();
    const runners = rules.open(1);
    try {
      const serve = async () => ({ language: 'typescript', tree, absent: null }) as never;
      const outcomes = await runners.judge(['one', 'two'].map((id) => ({ run: { root, rule: id, ruleFile: join(root, `.lawcheck/rules/${id}.mjs`), files: [file('a.ts', ['x'])], filesOf, serve } })));
      return { pids: new Set(outcomes.map((outcome) => ('findings' in outcome ? outcome.findings[0]?.message : JSON.stringify(outcome)))) };
    } catch (error) {
      return { errors: error instanceof Stop ? error.errors : error };
    } finally {
      mock.restoreAll();
      syncBuiltinESMExports();
      await runners.close();
    }
  });
}

test('test 2147: a tree whose nodes would take more memory than the system has left is not sent to the rule, and the run ends with the name of its file', async () => {
  const what = 'reading the tree of a.ts for the script rule one';
  const refused = await judgedWith(500_000, 100 * MiB);
  // macOS does not say what it has left, so nothing is refused there.
  if (process.platform === 'darwin') return void assert.ok('pids' in refused);
  assert.deepEqual(refused, { errors: [tooManyNodes(what, 'a.ts', 500_000)] });
  const { code, message, next } = tooManyNodes(what, 'a.ts', 500_000);
  assert.deepEqual([code, message], ['memory-too-large', `the 500,000 nodes of its syntax tree would take more memory than the system has left while ${what}`]);
  assert.equal(next, 'keep the rule one from calling tree() on a.ts, free memory on this machine, or ask the user to leave a.ts out of the types that list the rule one, then run lawcheck check again');
  assert.ok('pids' in (await judgedWith(400_000, 100 * MiB)), 'a tree smaller than the reserve of the memory guard is left to the guard');
});

test('test 2149: a runner that took a tree of more than half of the memory left ends with its rule, and any other judges the next rule', async () => {
  const runnersOf = async (left: number) => {
    const judged = await judgedWith(500_000, left);
    assert.ok('pids' in judged, JSON.stringify(judged));
    return judged.pids.size;
  };
  assert.equal(await runnersOf(200 * MiB), process.platform === 'darwin' ? 1 : 2);
  assert.equal(await runnersOf(4 * GiB), 1);
});

test('test 2148: what the system lost since the run turned to a file counts when the run says which file took its memory', () => {
  const progress = progressBuffer();
  const steps = new StepRecord();
  steps.attach(progress);
  const reading = { rss: 200 * MiB, available: 2 * GiB };
  const reads = new MemoryReads(progress, 'check', () => reading);
  steps.step('judging the files for the script rule one', SRC);
  assert.equal(reads.next(), null);
  reading.available = 100 * MiB;
  assert.equal(reads.next()?.file, SRC);
  const later = new MemoryReads(progress, 'check', () => reading);
  assert.equal(later.next()?.file, null, 'the system had lost it before');
});

test('test 2154: while uses are resolved the step has the name of the longest file past 1 MiB, and of none where all are shorter', async () => {
  const stepsOf = async (texts: Record<string, string>) => {
    const steps: string[] = [];
    const told = new StepRecord();
    mock.method(told, 'step', (what: string, file = '') => void steps.push(`${what}|${file}`));
    const bytes = Object.assign((path: string) => Buffer.from(texts[path]!), { startsBinary: () => false });
    const reader = openReader({ root: '/nowhere', files: Object.keys(texts), bytes, ownerOf: () => 'app', typeOf: () => 'app', record: told, threads: 1 });
    await reader.uses(Object.entries(texts).map(([path, content]) => ({ path, view: { language: 'typescript', parsePath: path, content } })));
    return steps.filter((step) => step.startsWith('resolving the uses'));
  };
  const comment = (chars: number) => `/*${'x'.repeat(chars)}*/\n`;
  assert.deepEqual(await stepsOf({ 'a.ts': comment(MiB), 'b.ts': comment(2 * MiB), 'c.ts': comment(MiB) }), ['resolving the uses|b.ts']);
  assert.deepEqual(await stepsOf({ 'a.ts': comment(10), 'b.ts': comment(1000) }), ['resolving the uses|']);
});

test('test 2169: a large file the run comes back to after a short step about another still counts with what it took, and not with what it gave back or what another took', () => {
  const quarter = runBound(memoryTotal()) / 4;
  const start = 100 * MiB;
  const past = 5 * quarter;
  // What each step has taken by its end; the last one passes the bound.
  const namedBy = (...taken: [string, number][]) => {
    const progress = progressBuffer();
    const steps = new StepRecord();
    steps.attach(progress);
    const reading = { rss: start, available: null };
    const reads = new MemoryReads(progress, 'check', () => reading);
    let error = null;
    for (const [file, rss] of taken) {
      steps.step(`reading ${file}`, file);
      reads.next();
      reading.rss = rss;
      error = reads.next();
    }
    assert.equal(error?.code, 'memory-too-large');
    return error?.file;
  };
  const near = 4 * quarter - 50 * MiB;
  assert.equal(namedBy([SRC, near], ['src/b.ts', near], [SRC, past - quarter + MiB]), SRC);
  assert.equal(namedBy([SRC, start + MiB], ['src/b.ts', near], [SRC, past - quarter + MiB]), null, 'another file took it');
  assert.equal(namedBy([SRC, near], ['src/b.ts', start], ['src/c.ts', near - MiB], [SRC, past - quarter + MiB]), null, 'the file gave its memory back, and another took it');
  assert.equal(namedBy([SRC, near], ['src/b.ts', start], ['src/c.ts', near], ['src/b.ts', past - quarter + MiB]), null, 'the file that comes last took little');
});
