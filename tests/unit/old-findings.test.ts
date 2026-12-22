import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { compareFindings } from '../../dist/core/judgement/old-findings.js';
import type { Comparable } from '../../dist/core/judgement/old-findings.js';
import { COMMIT, pure } from '../properties/support.ts';

const NONE = new Map<string, Set<number>>();
const found = (line: number, more: Partial<Comparable> = {}): Comparable => ({ file: 'a.ts', rule: 'r', message: 'holds {amount} lines', line, ...more });
const verdicts = (now: Comparable[], before: Comparable[], lines: number[] = []) =>
  compareFindings(now, before, new Map([['a.ts', new Set(lines)]])).map((one) => [one.old, one.before]);

test('test 1780: a finding the old text held is old wherever its line stands, and another file, rule or message is new', () => {
  assert.deepEqual(verdicts([found(9)], [found(1)], [9]), [[true, null]]);
  for (const other of [{ file: 'b.ts' }, { rule: 's' }, { message: 'other' }]) {
    assert.deepEqual(verdicts([found(1)], [found(1, other)]), [[false, null]]);
  }
});

test('test 1781: of equal findings as many are old as the old text held, and the new one stands on a line it did not have', () => {
  const now = [found(1), found(2), found(3), found(4)];
  const before = [found(1), found(2), found(3)];
  assert.deepEqual(verdicts(now, before, [2]), [[true, null], [false, null], [true, null], [true, null]]);
  assert.deepEqual(verdicts(now.slice(0, 2), before), [[true, null], [true, null]]);
  assert.deepEqual(verdicts(now, before), [[true, null], [true, null], [true, null], [false, null]]);
});

test('test 1782: an amount that fell or stayed is old, and one that rose is new with the number before', () => {
  const before = [found(1, { amount: 80 })];
  assert.deepEqual(verdicts([found(1, { amount: 75 })], before), [[true, null]]);
  assert.deepEqual(verdicts([found(1, { amount: 80 })], before), [[true, null]]);
  assert.deepEqual(verdicts([found(1, { amount: 85 })], before), [[false, 80]]);
});

test('test 1783: of several amounts each old one covers one new one, as many as can be, and a worse one never passes', () => {
  const amounts = (...of: number[]) => of.map((amount, i) => found(i + 1, { amount }));
  assert.deepEqual(verdicts(amounts(9), amounts(5, 3)), [[false, 5]]);
  assert.deepEqual(verdicts(amounts(8, 5), amounts(6, 10)), [[true, null], [true, null]]);
  assert.deepEqual(verdicts(amounts(3, 9), amounts(10)), [[false, null], [true, null]]);
  assert.deepEqual(verdicts(amounts(12, 7, 20), amounts(10, 8)), [[false, null], [true, null], [false, 10]]);
});

test('test 1783: an amount that is no number is never old and covers nothing', () => {
  assert.deepEqual(verdicts([found(1, { amount: NaN })], [found(1, { amount: 1 })]), [[false, 1]]);
  assert.deepEqual(verdicts([found(1, { amount: 1 })], [found(1, { amount: NaN })]), [[false, null]]);
});

test('test 1784: a finding with an amount and one without are not the same finding', () => {
  assert.deepEqual(verdicts([found(1, { amount: 1 })], [found(1)]), [[false, null]]);
  assert.deepEqual(verdicts([found(1)], [found(1, { amount: 1 })]), [[false, null]]);
});

const finding = fc.record(
  {
    file: fc.constantFrom('a.ts', 'b.ts'),
    rule: fc.constantFrom('r', 's'),
    message: fc.constantFrom('m', 'n {amount}'),
    amount: fc.integer({ min: 0, max: 5 }),
    line: fc.integer({ min: 1, max: 8 }),
  },
  { requiredKeys: ['file', 'rule', 'message'] },
);
const texts = fc.record({
  now: fc.array(finding, { maxLength: 8 }),
  before: fc.array(finding, { maxLength: 8 }),
  added: finding,
  lines: fc.uniqueArray(fc.integer({ min: 1, max: 8 })),
});

const newCount = (now: Comparable[], before: Comparable[], lines: Map<string, Set<number>>) =>
  compareFindings(now, before, lines).filter((one) => !one.old).length;

// The most that any pairing covers, found by trying each old one for each new one.
function mostCovered(now: Comparable[], before: Comparable[]): number {
  const [first, ...rest] = now;
  if (first === undefined) return 0;
  const same = (old: Comparable) =>
    old.file === first.file && old.rule === first.rule && old.message === first.message &&
    (old.amount === undefined) === (first.amount === undefined) && (old.amount ?? 0) >= (first.amount ?? 0);
  const paired = before.map((old, i) => (same(old) ? 1 + mostCovered(rest, before.filter((_, j) => j !== i)) : 0));
  return Math.max(mostCovered(rest, before), ...paired);
}

const reach = { classes: { 'some are old': (v: { now: Comparable[]; before: Comparable[] }) => compareFindings(v.now, v.before, NONE).some((one) => one.old) } };

test('test 1785: the pairing leaves as few new findings as any pairing can', () => {
  pure(COMMIT, texts, reach, ({ now, before, lines }) => {
    assert.equal(newCount(now, before, new Map([['a.ts', new Set(lines)]])), now.length - mostCovered(now, before));
  });
});

test('test 1786: the count of new findings never falls when a finding is added', () => {
  pure(COMMIT, texts, reach, ({ now, before, added, lines }) => {
    const on = new Map([['a.ts', new Set(lines)]]);
    assert.ok(newCount([...now, added], before, on) >= newCount(now, before, on));
  });
});

test('test 1787: the order of the findings does not change the answer', () => {
  pure(COMMIT, texts, reach, ({ now, before, lines }) => {
    const on = new Map([['a.ts', new Set(lines)], ['b.ts', new Set(lines)]]);
    const answer = (a: Comparable[], b: Comparable[]) => compareFindings(a, b, on).map((one) => JSON.stringify(one)).sort();
    assert.deepEqual(answer([...now].reverse(), [...before].reverse()), answer(now, before));
  });
});
