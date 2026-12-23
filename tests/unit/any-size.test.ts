import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { closeSync, ftruncateSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import { lookAt, readWhole } from '../../dist/adapters/disk/read-file.js';
import { GRAMMARS } from '../../dist/adapters/own-files/package.js';
import { OwnThread } from '../../dist/adapters/readers/own-thread.js';
import { openReader } from '../../dist/adapters/readers/rule-reads.js';
import { readError, errorItem, FileTooLarge, Stop, stepTooSlow } from '../../dist/core/report/errors.js';
import { entryOf } from '../../dist/core/report/codes.js';
import { FILE_TEXT_BYTES, PORTION_BYTES } from '../../dist/core/report/limits.js';
import { withoutFile } from '../../dist/core/report/next-steps.js';
import { addedWaivers, parseWaivers, waive } from '../../dist/core/waivers/waivers.js';
import { progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { lastStep } from '../../dist/protocol/progress-layout.js';
import { memoryError } from '../../dist/memory-error.js';
import { record } from '../../dist/thread.js';
import { append, GIT_ENV, inTemp, newRepository } from '../acceptance/helpers.ts';
import { later, turn } from '../harness/time.ts';
import { inside } from './run-inside.ts';

const why = (...ids: string[]) => ids.map((id) => `  ${id}:\n    why: ${id} holds.\n`).join('');
const FULL = ['check', '--full', '--base', 'main', '--json'];
const TREE = "export async function check({ files: [file] }) { const { root, absent } = await file.tree(); return [{ message: root === null ? absent : `${root.type} ${root.children.length}` }]; }\n";
const USES = "export async function check({ files: [file] }) { const { uses, absent } = await file.uses(); return [{ message: uses === null ? absent : uses.map((use) => use.file).join() }]; }\n";

interface Found {
  code: string;
  file: string;
  line?: number;
  message: string;
}

async function foundIn(repo: string): Promise<string[]> {
  const { stdout } = await inside(repo, FULL, GIT_ENV);
  const report = JSON.parse(stdout) as { findings?: Found[] };
  assert.ok(report.findings !== undefined, stdout.slice(0, 1_000));
  return report.findings.map(({ code, file, line, message }) => `${file}:${line ?? ''} ${code} ${message}`).sort();
}

test('test 1910: a file of 700 KB gets its tree, its uses and its findings, and one read only for what it declares gives its names', async () => {
  await inTemp(async (dir) => {
    const pad = '// a line of text that fills the file\n'.repeat(18_500);
    assert.ok(pad.length > 700_000);
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': `lawcheck: 0.1.0\nrules:\n${why('tree', 'uses')}types:\n  app:\n    paths: ["app/**"]\n    may_use: [app]\n    rules: [tree, uses]\n  lib:\n    paths: ["lib/**"]\n`,
      '.lawcheck/rules/tree.mjs': TREE,
      '.lawcheck/rules/uses.mjs': USES,
      'app/a.ts': `${pad}import { b } from '../lib/b.js';\nexport const a = b;\n`,
      'lib/b.ts': 'export const b = 1;\n',
      'app/Shop.java': 'package app;\nimport gen.Price;\npublic class Shop { Price price; }\n',
      'gen/deep/Price.java': `package gen;\n${pad}public class Price {}\n`,
    });
    assert.deepEqual(await foundIn(repo), [
      'app/Shop.java: tree program 3',
      'app/Shop.java: uses gen/deep/Price.java',
      'app/Shop.java:2 forbidden-use app may not use gen/deep/Price.java, which has no type; its may_use is [app]',
      'app/a.ts: tree program 18502',
      'app/a.ts: uses lib/b.ts',
      'app/a.ts:18501 forbidden-use app may not use lib (lib/b.ts); its may_use is [app]',
    ]);
  });
});

test('test 1911: a file may hold as many bytes as the longest text, and one byte more is file-too-large', async () => {
  await inTemp(async (dir) => {
    const full = join(dir, 'a.txt');
    const sized = (size: number) => {
      const fd = openSync(full, 'w');
      writeSync(fd, 'x'.repeat(8_000));
      ftruncateSync(fd, size);
      closeSync(fd);
    };
    const refused = (most: number, read: () => unknown) => assert.throws(read, (error: unknown) => error instanceof FileTooLarge && error.bytes === most + 1 && error.most === most);
    assert.equal(FILE_TEXT_BYTES, 536_870_888);
    sized(FILE_TEXT_BYTES);
    assert.equal(lookAt(full, 'a.txt').size, FILE_TEXT_BYTES);
    sized(FILE_TEXT_BYTES + 1);
    refused(FILE_TEXT_BYTES, () => lookAt(full, 'a.txt'));
    const own = 16 * 1024 * 1024;
    sized(own);
    assert.equal(readWhole(full, 'a.txt').length, own);
    sized(own + 1);
    refused(own, () => readWhole(full, 'a.txt'));
  });
});

test('test 2165: the step for a file too large names the limit that file has, which is lower for a file of Lawcheck itself', () => {
  const stepFor = (path: string, most: number) => {
    const item = readError(path, new FileTooLarge(path, most + 1, most));
    return item.next ?? entryOf(item.code).next({ ...item, command: 'check' });
  };
  assert.equal(stepFor('.lawcheck/rules/own.mjs', 16 * 1024 * 1024), 'make .lawcheck/rules/own.mjs hold at most 16,777,216 bytes, then run lawcheck check');
  assert.equal(stepFor('a.ts', FILE_TEXT_BYTES), 'make a.ts hold at most 536,870,888 bytes, or ask the user to leave it out of the types with a pattern that starts with ! in .lawcheck/law.yaml, then run lawcheck check');
});

// How many runners of script rules live at once while the body runs, how many threads the readers start, and how many of those are left.
async function counted(body: () => Promise<void>): Promise<{ runners: number; threads: number; left: number }> {
  let alive = 0;
  let runners = 0;
  let threads = 0;
  let left = 0;
  const onWorker = (worker: Worker) => {
    threads++;
    left++;
    worker.once('exit', () => left--);
  };
  const watch = (message: unknown) => {
    const { process: child } = message as { process: ChildProcess };
    later(() => {
      if (!child.spawnargs.some((word) => word.endsWith('runner.js'))) return;
      runners = Math.max(runners, ++alive);
      child.once('close', () => alive--);
    });
  };
  channel('child_process').subscribe(watch);
  process.on('worker', onWorker);
  try {
    await body();
  } finally {
    channel('child_process').unsubscribe(watch);
    process.off('worker', onWorker);
  }
  return { runners, threads, left };
}

test('test 1912: a file over 8 MiB gets the answers a small one gets, from a thread that ends with it, and one runner at a time judges it', async () => {
  await inTemp(async (dir) => {
    const rules = ['one', 'two', 'three'];
    const slow = "export async function check({ files: [file] }) { await new Promise((done) => setTimeout(done, 150)); const { root } = await file.tree(); return [{ message: `${root.children.length}` }]; }\n";
    const text = (pad: number) => `import { b } from '../lib/b.js';\n/*${'x'.repeat(pad)}*/\nexport const a = b;\n`;
    const files = (pad: number) => ({
      '.lawcheck/law.yaml': `lawcheck: 0.1.0\nrules:\n${why(...rules, 'uses')}types:\n  app:\n    paths: ["app/**"]\n    may_use: [app]\n    rules: [${rules.join(', ')}, uses]\n  lib:\n    paths: ["lib/**"]\n`,
      ...Object.fromEntries(rules.map((rule) => [`.lawcheck/rules/${rule}.mjs`, slow])),
      '.lawcheck/rules/uses.mjs': USES,
      'app/a.ts': text(pad),
      'app/Shop.java': 'package app;\nimport gen.Price;\npublic class Shop { Price price; }\n',
      'gen/Price.java': `package gen;\n/*${'x'.repeat(pad)}*/\npublic class Price {}\n`,
      'lib/b.ts': 'export const b = 1;\n',
    });
    let small: string[] = [];
    assert.equal((await counted(async () => void (small = await foundIn(newRepository(join(dir, 'small'), files(10)))))).threads, 0);
    assert.ok(small.includes('app/a.ts:1 forbidden-use app may not use lib (lib/b.ts); its may_use is [app]'), small.join('\n'));
    const large = newRepository(join(dir, 'large'), files(PORTION_BYTES));
    assert.deepEqual(await foundIn(large), small);
    const only = newRepository(join(dir, 'only'), { ...files(PORTION_BYTES), 'app/Shop.java': '\u0000' });
    const { runners, threads, left } = await counted(async () => void (await foundIn(only)));
    // One parse gives the tree to every rule, and the uses to the rule and to may_use.
    assert.deepEqual({ runners, threads, left }, { runners: 1, threads: 1, left: 0 });
  });
});

test('test 1913: the read of a large file by a thread of its own ends after 30 seconds with its name and what to leave out, though the command shows that it is alive', async (t) => {
  const progress = progressBuffer();
  record.attach(progress);
  let room = 0;
  const own = new OwnThread({ grammarDir: GRAMMARS, record, makeRoom: async () => void room++ });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const what = 'reading the tree of src/a.ts for the script rule no-todo';
  const read = own.read({ what, file: 'src/a.ts', tree: true, wanted: undefined, view: { language: 'typescript', parsePath: 'src/a.ts', content: "'".repeat(PORTION_BYTES + 1) } });
  const ended = assert.rejects(read, (error: unknown) => {
    assert.ok(error instanceof Stop);
    assert.deepEqual(error.errors, [stepTooSlow(what, 'src/a.ts')]);
    return true;
  });
  await turn();
  assert.deepEqual([room, lastStep(progress).what, lastStep(progress).file], [1, what, 'src/a.ts']);
  t.mock.timers.tick(30_000);
  await ended;
});

test('test 2339: a Swift file of open brackets, which the parser reads for minutes, ends after 30 seconds with its name', async (t) => {
  const own = new OwnThread({ grammarDir: GRAMMARS, record, makeRoom: async () => undefined });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const file = 'app/Deep.swift';
  const what = `reading the uses of ${file}`;
  const wanted = { file, language: 'swift', uses: true, declarations: true };
  const read = own.read({ what, file, tree: false, wanted, view: { language: 'swift', parsePath: file, content: '('.repeat(300_000) } });
  const ended = read.then(() => null, (error: unknown) => (error instanceof Stop ? error.errors : error));
  await turn();
  t.mock.timers.tick(30_000);
  assert.deepEqual(await ended, [stepTooSlow(what, file)]);
});

test('test 1918: a large file whose read passes 30 seconds ends the run, whether a rule asks for its tree or its uses or the law judges its uses, and is never an absence a rule could pass over', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const file = { path: 'src/a.ts', text: "'".repeat(PORTION_BYTES + 1) };
  const bytes = Object.assign(() => Buffer.from(file.text), { startsBinary: () => false });
  const view = { language: 'typescript', parsePath: file.path, content: file.text };
  const asker = 'the script rule no-todo';
  const reads = [
    [`reading the tree of src/a.ts for ${asker}`, (reader: ReturnType<typeof openReader>) => reader.serve([file], asker)('tree', file)],
    [`reading the uses of src/a.ts for ${asker}`, (reader: ReturnType<typeof openReader>) => reader.serve([file], asker)('uses', file)],
    ['reading the uses of src/a.ts', (reader: ReturnType<typeof openReader>) => reader.uses([{ path: file.path, view }])],
  ] as const;
  for (const [what, read] of reads) {
    const progress = progressBuffer();
    record.attach(progress);
    const reader = openReader({ root: '/nowhere', files: [file.path], bytes, ownerOf: () => 'app', typeOf: () => 'app', record });
    const ended = read(reader).then(() => null, (error: unknown) => error);
    // The step names the file from the moment its thread starts, and the time of the thread starts with it.
    while (lastStep(progress).file !== file.path || lastStep(progress).what !== what) await turn();
    await turn();
    t.mock.timers.tick(30_000);
    const error = await ended;
    assert.ok(error instanceof Stop, what);
    assert.deepEqual(error.errors, [stepTooSlow(what, file.path)]);
  }
});

test('test 1914: the next line of a step that is too slow or takes too much memory fits what it was reading of the file', () => {
  const next = (what: string) => withoutFile('a.ts', what);
  const types = 'ask the user to leave a.ts out of the types with a pattern that starts with ! in .lawcheck/law.yaml';
  assert.equal(next('reading a.ts'), types);
  assert.equal(next('typing a.ts'), types);
  assert.equal(next('judging the files for the script rule no-todo'), 'ask the user to leave a.ts out of the types that list the rule no-todo');
  assert.equal(next('judging the files for the companion of the reviewer rule clear'), 'ask the user to leave a.ts out of the types that list the rule clear');
  assert.equal(next('resolving the uses'), 'ask the user to leave a.ts out of the types whose may_use is in force');
  assert.equal(next('printing the tree of a.ts'), 'take a smaller file of the same language');
  assert.equal(next('reading the tree of a.ts'), 'take a smaller file of the same language');
  const slow = (what: string, file: string | null) => entryOf('step-too-slow').next({ ...errorItem('step-too-slow', stepTooSlow(what, file).message), file, command: 'check' });
  assert.equal(slow('reading the uses of a.ts', 'a.ts'), 'ask the user to leave a.ts out of the types whose may_use is in force, then run lawcheck check again');
  assert.equal(slow('reading what A.cs declares', 'A.cs'), 'ask the user to keep A.cs out of the files git lists here (git rm --cached, and a line in .gitignore), since Lawcheck reads it for what it declares, then run lawcheck check again');
  assert.equal(slow('typing a.ts', null), 'simplify the content pattern that backtracks on a.ts, then run lawcheck check again');
});

test('test 1917: a run that leaves the system no memory names the file that took it, and says to leave it out or to free memory', () => {
  const what = 'reading the uses of a.ts';
  const at = { what, file: 'a.ts', command: 'check', room: { bound: 1, allowed: 1 } };
  const { file, message, next } = memoryError('system-file', at);
  assert.deepEqual([file, message, next], ['a.ts', `the system had less than 128 MiB of memory left while ${what}`, 'free memory on this machine, or ask the user to leave a.ts out of the types whose may_use is in force, then run lawcheck check again']);
  assert.deepEqual([memoryError('system', at).file, memoryError('system', at).next], [null, 'free memory on this machine, or run Lawcheck where it has more, then run lawcheck check again']);
});

test('test 1915: a file of 180,000 waivers is read, matched with its findings and compared with its base in one pass each', () => {
  const rules = new Set(['a', 'b']);
  const marker = ['lawcheck', 'waive'].join('-');
  const count = 180_000;
  const alone = Array.from({ length: count }, () => `// ${marker} a -- the reason`);
  const above = parseWaivers([...alone, 'x();'], rules).waivers;
  assert.deepEqual([above[0]!.covers, above.at(-1)!.covers], [count + 1, count + 1]);
  assert.deepEqual(parseWaivers(alone, rules).waivers.map(({ covers }) => covers).filter((line) => line !== null), []);
  const own = Array.from({ length: count }, (_, at) => `x(${at}); // ${marker} a -- the reason`);
  const waivers = parseWaivers(own, rules).waivers;
  for (let line = 1; line <= count; line++) assert.ok(waive(waivers, 'a', line));
  assert.ok(waivers.every(({ waived }) => waived === 1));
  assert.equal(waive(waivers, 'b', 7), false);
  const added = addedWaivers(waivers, own, parseWaivers(own.slice(0, -1), rules).waivers, own.slice(0, -1));
  assert.deepEqual([...added].map(({ line }) => line), [count]);
});

test('test 1916: of the waivers that cover one line, the one on the line drops a finding, then the nearest above it, and none of another rule', () => {
  const marker = ['lawcheck', 'waive'].join('-');
  const lines = [`// ${marker} a -- far`, `// ${marker} a -- near`, `// ${marker} b -- other`, `x(); // ${marker} a -- own`, `// ${marker} a -- far`, `// ${marker} a -- near`, `// ${marker} b -- other`, 'y();', `// ${marker} a -- none`];
  const { waivers } = parseWaivers(lines, new Set(['a', 'b']));
  assert.deepEqual(waivers.map(({ covers }) => covers), [4, 4, 4, 4, 8, 8, 8, null]);
  for (const line of [4, 8]) assert.ok(waive(waivers, 'a', line));
  assert.ok(waive(waivers, 'b', 8));
  assert.equal(waive(waivers, 'a', 9), false);
  assert.equal(waive(waivers, 'a', 3), false);
  assert.deepEqual(waivers.map(({ waived }) => waived), [0, 0, 0, 1, 0, 1, 1, 0]);
});
