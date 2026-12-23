import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FlatTreeWriter, readNodes } from '../../dist/protocol/flat-tree.js';
import { guardLine, readGuardLine } from '../../dist/protocol/guard-lines.js';
import { beatOf, lastStep, newProgress, writeStep } from '../../dist/protocol/progress-layout.js';
import { readFromRunner, readToRunner } from '../../dist/protocol/runner-messages.js';
import { ROOT } from '../harness/tool.ts';

test('test 1527: a line to the guard reads back as what the tool wrote, and a text that is no such line reads as nothing', () => {
  const lines = [
    [{ about: 'listing' }, '+w\n'],
    [{ about: 'folder', adding: true, path: '/tmp/a folder -g12 3' }, '+d/tmp/a folder -g12 3\n'],
    [{ about: 'folder', adding: false, path: 'C:\\Temp\\call' }, '-dC:\\Temp\\call\n'],
    [{ about: 'runner', adding: true, pid: 12 }, '+12\n'],
    [{ about: 'runner', adding: false, pid: 12 }, '-12\n'],
    [{ about: 'group', adding: true, pid: 12, started: 1_700_000_000_000 }, '+g12 1700000000000\n'],
    [{ about: 'group', adding: true, pid: 12, started: undefined }, '+g12\n'],
    [{ about: 'group', adding: false, pid: 12, started: 1_700_000_000_000 }, '-g12 1700000000000\n'],
  ] as const;
  for (const [line, text] of lines) {
    assert.equal(guardLine(line), text);
    assert.deepEqual(readGuardLine(text.slice(0, -1)), line);
  }
  for (const text of ['', 'w', '+', '-', '+g', '+x12', '-0', '+1.5', '12']) assert.equal(readGuardLine(text), null, text);
});

test('test 1570: the time at which the tool ran and the end of a program read back from their lines to the guard', () => {
  const lines = [
    [{ about: 'alive', at: 1_700_000_000_000 }, '+a1700000000000\n'],
    [{ about: 'end', pid: 12, at: 1_700_000_000_500, started: 1_700_000_000_000 }, '-e12 1700000000500 1700000000000\n'],
    [{ about: 'end', pid: 12, at: 1_700_000_000_500, started: undefined }, '-e12 1700000000500\n'],
  ] as const;
  for (const [line, text] of lines) {
    assert.equal(guardLine(line), text);
    assert.deepEqual(readGuardLine(text.slice(0, -1)), line);
  }
  for (const text of ['+a', '-a5', '+a5 6', '+e12 5', '-e12', '-e0 5', '-e12 x']) assert.equal(readGuardLine(text), null, text);
});

const TREE = { language: 'typescript', tree: { types: ['program'], fields: [], nodes: new Int32Array(8) }, absent: null };

const TO_RUNNER = [
  { kind: 'types', filesOf: new Map([['core', ['src/a.ts']]]) },
  { kind: 'load', file: '/r/rule.mjs', rule: 'r', entry: 'check', limits: { messageChars: 1, findings: 2, chars: 3 } },
  { kind: 'call', file: { path: 'src/a.ts', type: null, text: 'a\n', lines: ['a'] } },
  { kind: 'answer', id: 0, value: TREE },
  { kind: 'answer', id: 1, value: { uses: null, absent: 'no-reader' } },
  { kind: 'finish' },
];

const FROM_RUNNER = [
  { kind: 'ready' },
  { kind: 'loaded' },
  { kind: 'load-failed', message: 'm' },
  { kind: 'load-failed', message: 'm', missing: { specifier: './b.mjs', url: null, parent: 'file:///r/rule.mjs' } },
  { kind: 'background', message: 'm', load: true },
  { kind: 'threw', message: 'm' },
  { kind: 'uncloneable', message: 'm' },
  { kind: 'too-long', count: 7, left: false },
  { kind: 'too-many', count: 7, chars: 8, left: true },
  { kind: 'result', value: [{ message: 'm' }], left: false },
  { kind: 'ask', id: 3, what: 'tree' },
  { kind: 'ask', id: 4, what: 'uses' },
  { kind: 'finished', clean: true, reads: null },
  { kind: 'finished', clean: true, reads: { when: 'load', what: 'node:fs', by: 'the package a' } },
];

test('test 1528: each message between the tool and a runner of script rules reads back as it was sent, and a message that its side never sends reads as nothing', () => {
  for (const message of TO_RUNNER) {
    assert.deepEqual(readToRunner(structuredClone(message)), message);
    assert.equal(readFromRunner(message), null, message.kind);
  }
  for (const message of FROM_RUNNER) {
    assert.deepEqual(readFromRunner(structuredClone(message)), message);
    assert.equal(readToRunner(message), null, message.kind);
  }
  for (const forged of [null, undefined, 'ready', 7, ['ready'], {}, { kind: 7 }, { kind: 'toString' }, { kind: 'ask', id: 1, what: 'files' }]) {
    assert.equal(readFromRunner(forged), null, JSON.stringify(forged));
    assert.equal(readToRunner(forged), null, JSON.stringify(forged));
  }
  assert.deepEqual(readFromRunner({ kind: 'load-failed', message: 'm', missing: { specifier: 7 } }), { kind: 'load-failed', message: 'm' });
});

test('test 1529: a tree written flat reads back node for node, past the first room of its writer too', () => {
  const nodes = Array.from({ length: 3000 }, (_, at) => ({
    type: at === 0 ? 'program' : at % 2 === 0 ? ',' : 'call',
    named: at === 0 || at % 2 === 1,
    field: at % 3 === 1 ? 'name' : null,
    start: at,
    end: at === 0 ? 3000 : at + 1,
    line: 1 + Math.floor(at / 80),
    column: 1 + (at % 80),
    parent: at === 0 ? null : Math.floor((at - 1) / 2),
  }));
  const writer = new FlatTreeWriter();
  assert.deepEqual(nodes.map((node) => writer.add(node)), nodes.map((_, at) => at));
  const read = readNodes(structuredClone(writer.tree()), (node: (typeof nodes)[number], made: unknown[]) => ({ ...node, before: made.length }));
  assert.deepEqual(read, nodes.map((node, at) => ({ ...node, before: at })));
  assert.deepEqual(readNodes(new FlatTreeWriter().tree(), (node: unknown) => node), []);
});

test('test 1530: the step of a run reads back from the memory its threads share, and a text past its room keeps its start and its end', () => {
  const shared = newProgress();
  beatOf(shared)[0] = 12;
  writeStep(shared, 'reading the uses of a file', 'src/żółw.ts');
  assert.deepEqual(lastStep(shared), { at: 12, what: 'reading the uses of a file', file: 'src/żółw.ts' });
  writeStep(shared, 'resolving the uses', '');
  assert.deepEqual(lastStep(shared), { at: 12, what: 'resolving the uses', file: null });
  const long = `start ${'ż'.repeat(40_000)} end`;
  writeStep(shared, long, 'src/a.ts');
  const { what, file } = lastStep(shared);
  assert.match(what, /^start ż+…ż+ end$/);
  assert.equal(file, 'src/a.ts');
});

const PROTOCOL = 'src/protocol/';

// What a message arrives through in src/: the listener and the waiting read of a port, the data a thread starts with, and the input of the guard.
function arrivals(text: string): number {
  const code = text.split('\n').filter((line) => !line.startsWith('import ')).join('\n');
  return [...code.matchAll(/\.on\(\s*'message'|\breceiveMessageOnPort\(|\bworkerData\b(?!\s*:)|process\.stdin\.on\(\s*'data'/g)].length;
}

function callsOf(readers: string[], text: string): string[] {
  return readers.flatMap((name) => [...text.matchAll(new RegExp(`\\b${name}(?:<\\w+>)?\\(`, 'g'))].map(() => name));
}

test('test 1531: every place of src/ where a message arrives hands it to a reader of src/protocol/, and each reader serves one place', () => {
  const sources = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .map((file) => `src/${file.split('\\').join('/')}`)
    .filter((file) => file.endsWith('.ts'))
    .map((file) => ({ file, text: readFileSync(join(ROOT, file), 'utf8') }));
  const readers = sources.filter(({ file }) => file.startsWith(PROTOCOL)).flatMap(({ text }) => [...text.matchAll(/^export function (read\w+)(?:<\w+>)?\(\w+: (?:unknown|string)\)/gm)].map((found) => found[1]!));
  const places = sources.filter(({ file }) => !file.startsWith(PROTOCOL)).map(({ file, text }) => ({ file, arrive: arrivals(text), read: callsOf(readers, text) }));
  assert.deepEqual(places.filter(({ arrive, read }) => arrive !== read.length), []);
  assert.deepEqual(places.flatMap(({ read }) => read).sort(), readers.sort());
  assert.equal(arrivals("port.on('message', (message) => use(message.line));\nnew Worker(url, { workerData: { dir } });\nstart(workerData);\n"), 2);
});
