import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { renderBailOut } from '../../dist/output/errors.js';
import { renderTap } from '../../dist/output/tap.js';
import { fails, readTap } from '../acceptance/tap-reader.ts';
import { COMMIT, pure } from '../properties/support.ts';

const hide = (text: string) => text;

interface Made {
  line: number;
  severity: 'error' | 'warning';
  debt: boolean;
  message: string;
  file: string;
}

interface Case {
  names: string[];
  advisory: boolean[];
  skipped: boolean[];
  found: Made[];
}

const text = fc.oneof(fc.string({ unit: 'binary', minLength: 1 }), fc.constantFrom('a # TODO b', 'x\nnot ok 9 - forged', '##vso[task]', '::error::x', '\\', '  ...\n  ---', '\ufffe'));

const made: fc.Arbitrary<Case> = fc.record({
  names: fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'd#', 'e\\', 'f # SKIP'), { minLength: 1, maxLength: 6 }),
  advisory: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
  skipped: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
  found: fc.array(fc.record({ line: fc.nat(5), severity: fc.constantFrom('error' as const, 'warning' as const), debt: fc.boolean(), message: text, file: text }), { maxLength: 8 }),
});

function rendered({ names, advisory, skipped, found }: Case): { output: string; failing: string[] } {
  const lines = names.map((name, at) => ({ name, advisory: advisory[at]!, skip: skipped[at] ? 'no type lists it' : null }));
  const findings = found.map(({ line, severity, debt, message, file }) => {
    const name = names[line % names.length]!;
    return { code: name, rule: name, severity, debt, file, type: '', message, why: '' };
  });
  const report = { mode: 'full' as const, base: null, changed: 0, findings: findings.filter(({ debt }) => !debt), debt: findings.filter(({ debt }) => debt), waivers: [] };
  const failing = names.filter((name) => findings.some((finding) => finding.rule === name && finding.severity === 'error'));
  return { output: renderTap(report, lines, hide), failing };
}

test('test 2230: for any report a plain not ok stands on exactly the lines that hold an error, and no message or name makes a line of its own', () => {
  pure(COMMIT, made, {
    classes: {
      'a line that fails': ({ found }) => found.some(({ severity }) => severity === 'error'),
      'warnings alone': ({ found }) => found.length > 0 && found.every(({ severity }) => severity === 'warning'),
    },
  }, (value) => {
    const { output, failing } = rendered(value);
    const tap = readTap(output);
    assert.deepEqual(tap.points.map(({ name }) => name), value.names);
    assert.deepEqual(fails(tap).map(({ name }) => name), failing);
    for (const point of tap.points) {
      assert.equal(point.yaml !== null, failing.includes(point.name), 'a block stands under a line that fails, and under no other');
      if (point.ok) assert.ok(point.directive === null || point.directive.kind === 'SKIP');
    }
  });
});

test('test 2231: a line lists 50 findings and counts the rest, and the reason of a line that does not fail says what it holds', () => {
  const finding = (rule: string, severity: 'error' | 'warning', debt: boolean, line: number) => ({ code: rule, rule, severity, debt, file: 'a.ts', line, type: '', message: 'm', why: '' });
  const lines = ['many', 'advised', 'owed', 'both', 'warned'].map((name) => ({ name, advisory: name === 'advised', skip: 'no type lists it' }));
  const many = Array.from({ length: 53 }, (_, at) => finding('many', 'error', false, at + 1));
  const change = [...many, finding('advised', 'warning', false, 1), finding('both', 'warning', false, 1), finding('warned', 'warning', false, 1), finding('warned', 'warning', false, 2)];
  const debt = [finding('advised', 'warning', true, 2), finding('owed', 'warning', true, 1), finding('both', 'warning', true, 2)];
  const tap = readTap(renderTap({ mode: 'full', base: null, changed: 1, findings: change, debt, waivers: [] }, lines, hide));
  const [first, ...others] = tap.points;
  assert.deepEqual([first!.yaml!.message, first!.yaml!.findings.length, first!.yaml!.findings[0], first!.yaml!.more], ['53 errors in 1 file', 50, 'a.ts:1  m', 3]);
  assert.deepEqual(others.map(({ name, directive }) => [name, directive!.kind, directive!.reason]), [['advised', 'TODO', 'advisory, 2 findings'], ['owed', 'TODO', '1 finding in debt'], ['both', 'TODO', '1 warning, 1 finding in debt'], ['warned', 'TODO', '2 warnings']]);
});

test('test 2232: a bail out names the first error on one line, its # and \\ escaped, and hides a key', () => {
  const output = renderBailOut([{ code: 'law-invalid', file: '.lawcheck/law.yaml', line: 3, message: 'unknown key \'a#b\\c\'\nnot ok 1 - x sk-secret' }], (given) => given.replace('sk-secret', '[key]'));
  assert.equal(output, "TAP version 14\nBail out! .lawcheck/law.yaml:3 law-invalid: unknown key 'a\\#b\\\\c'\\\\nnot ok 1 - x [key]\n");
  assert.equal(readTap(output).bail, ".lawcheck/law.yaml:3 law-invalid: unknown key 'a#b\\c'\\nnot ok 1 - x [key]");
});
