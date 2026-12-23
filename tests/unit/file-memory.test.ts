import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import { readWhole } from '../../dist/adapters/disk/read-file.js';
import { limitedAbove, memoryTotal, runnerLimit } from '../../dist/adapters/machine/capacity.js';
import { progressBuffer, StepRecord } from '../../dist/adapters/machine/step-record.js';
import { GRAMMARS } from '../../dist/adapters/own-files/package.js';
import { OwnThread } from '../../dist/adapters/readers/own-thread.js';
import { openReader } from '../../dist/adapters/readers/rule-reads.js';
import { RUNES } from '../../dist/adapters/readers/runes.js';
import { FileTooLarge, heapFull, parserFull, Stop } from '../../dist/core/report/errors.js';
import { memoryCase, OWN_FILE_BYTES, PORTION_BYTES, runBound } from '../../dist/core/report/limits.js';
import { mayWait } from '../../dist/watches.js';
import { inTemp, newRepository } from '../acceptance/helpers.ts';
import { file, filesOf, record, rules } from './runner-bench.ts';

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
  const onWorker = (worker: Worker) => void setImmediate(() => end(worker));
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
  assert.equal(next, `leave ${SRC} out of the types whose may_use is in force, or give Node more memory (NODE_OPTIONS=--max-old-space-size), then run lawcheck check again`);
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
  assert.equal(next, `leave ${SRC} out of the types whose may_use is in force, then run lawcheck check again`);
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

test('test 1939: a file over 1 MiB is judged by one runner that starts for it and ends after it, and only its step has the name of its file', async () => {
  await inTemp(async (dir) => {
    const ids = ['one', 'two', 'three'];
    const rule = "export async function check() { await new Promise((done) => setTimeout(done, 250)); return [{ message: String(process.pid) }]; }\n";
    const root = newRepository(dir, Object.fromEntries(ids.map((id) => [`.lawcheck/rules/${id}.mjs`, rule])));
    const steps: string[] = [];
    mock.method(record, 'step', (_what: string, file = '') => void steps.push(file));
    const runners = rules.open(3);
    const judgedBy = async (text: string) => {
      const files = [{ ...file('a.ts', []), text }];
      const outcomes = await runners.judge(ids.map((id) => ({ run: { root, rule: id, ruleFile: join(root, `.lawcheck/rules/${id}.mjs`), files, filesOf } })));
      return new Set(outcomes.map((outcome) => ('findings' in outcome ? outcome.findings[0]?.message : 'no finding')));
    };
    try {
      const before = await judgedBy('x'.repeat(MiB));
      assert.deepEqual([...new Set(steps.splice(0))], ['']);
      const heavy = await judgedBy('x'.repeat(MiB + 1));
      assert.deepEqual([...new Set(steps.splice(0))], ['a.ts']);
      const after = await judgedBy('x');
      assert.ok(before.size > 1, 'the rules of a shorter file share the runners');
      assert.equal(heavy.size, 1);
      assert.equal(new Set([...before, ...heavy, ...after]).size, before.size + 1 + after.size);
    } finally {
      mock.restoreAll();
      await runners.close();
    }
  });
});
