import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyCase, BASE, baseRepo, fixtureConfig, sh } from './fixture.ts';
import { judge, type Report } from './guard.ts';

const CASES = join(fileURLToPath(new URL('.', import.meta.url)), 'cases');

test('question 95: the suite guard, a number with no direction in tests/numbers.ts fails even when nothing else changed', () => {
  const repo = baseRepo({ ...BASE, 'tests/numbers.ts': BASE['tests/numbers.ts']!.replace("SEED: 'fixed', ", '') });
  try {
    applyCase(repo, join(CASES, 'accepted-new-test.diff'));
    const report = judge(repo.dir, { base: 'main', head: 'work' }, fixtureConfig(), '2026-11-15');
    assert.deepEqual(report.findings.map((f) => [f.kind, f.subject, f.cleared]), [['number-unclassified', 'SEED', false]]);
  } finally {
    repo.done();
  }
});


const BUDGET_NUMBERS = [
  'export const SEED = 20261115;',
  'export const RUN_BUDGET_MS = 20_000;',
  'export const LEFTOVER_GRACE_MS = 2_000;',
  'export const LIMITS_RUN_MS = 120_000;',
  'export const LIMITS_LARGE_RUN_MS = 300_000;',
  'export const LIMITS_RULES_RUN_MS = 400_000;',
  "export const stronger: Record<string, 'higher' | 'lower' | 'fixed'> = { SEED: 'fixed', RUN_BUDGET_MS: 'lower', LEFTOVER_GRACE_MS: 'lower', LIMITS_RUN_MS: 'lower', LIMITS_LARGE_RUN_MS: 'lower', LIMITS_RULES_RUN_MS: 'lower' };",
  '',
].join('\n');

function budgetChange(before: string[], after: string[]): Report {
  const file = (tests: string[]): string => ["import { test } from 'node:test';", "import { run } from '../harness/run.ts';", '', ...tests, ''].join('\n');
  const repo = baseRepo({ ...BASE, 'tests/numbers.ts': BUDGET_NUMBERS, 'tests/limits/large.test.ts': file(before) });
  try {
    writeFileSync(join(repo.dir, 'tests/limits/large.test.ts'), file(after));
    sh(repo.dir, ['commit', '-q', '--allow-empty', '-a', '-m', 'the budgets change']);
    return judge(repo.dir, { base: 'main', head: 'work' }, fixtureConfig(), '2026-11-15');
  } finally {
    repo.done();
  }
}

const call = (budget: string | null, title = 'test 4: a large run ends in time'): string[] => [`test('${title}', async () => {`, `  await run(['check']${budget === null ? '' : `, { budget: ${budget} }`});`, '});', ''];
const raised = (report: Report): string[] => report.findings.filter((f) => f.kind === 'threshold-lowered').map((f) => f.detail);

test('question 95: the suite guard, a time a test names rises when one call of it names a larger time, though the test names a larger one elsewhere', () => {
  const both = (first: string): string[] => ["test('test 4: two runs end in time', async () => {", `  await run(['check'], { budget: ${first} });`, "  await run(['check'], { budget: 'LIMITS_RULES_RUN_MS' });", '});', ''];
  assert.deepEqual(raised(budgetChange(both("'LIMITS_RUN_MS'"), both("'LIMITS_RUN_MS'"))), []);
  assert.deepEqual(raised(budgetChange(both("'LIMITS_RUN_MS'"), both("'LIMITS_LARGE_RUN_MS'"))), ['the test "test 4: two runs end in time" names a larger budget: 120000 ms -> 300000 ms, a time of tests/numbers.ts that a test or the harness picks']);
  assert.deepEqual(raised(budgetChange(both("'LIMITS_LARGE_RUN_MS'"), both("'LIMITS_RUN_MS'"))), []);
});

test('question 95: the suite guard, a test renamed with a larger time is a rise, and a new test or a rename with the same time is not', () => {
  const renamed = budgetChange(call("'LIMITS_RUN_MS'"), call("'LIMITS_LARGE_RUN_MS'", 'test 4: a large run ends in time, renamed'));
  assert.deepEqual(raised(renamed), ['the test "test 4: a large run ends in time, renamed" names a larger budget than any test this change removes from the file: 120000 ms -> 300000 ms, a time of tests/numbers.ts that a test or the harness picks']);
  assert.deepEqual(raised(budgetChange(call("'LIMITS_RUN_MS'"), call("'LIMITS_RUN_MS'", 'test 4: a large run ends in time, renamed'))), []);
  assert.deepEqual(raised(budgetChange(call("'LIMITS_RUN_MS'"), call("'LIMITS_RUN_MS'", 'test 4: a large run ends in time, renamed').concat(call("'LIMITS_RUN_MS'", 'test 5: another')))), []);
  assert.deepEqual(raised(budgetChange(call("'LIMITS_RUN_MS'"), [...call("'LIMITS_RUN_MS'"), ...call("'LIMITS_LARGE_RUN_MS'", 'test 6: a new test')])), []);
});

test('question 95: the suite guard, a call that drops its named time falls to the default and is a rise, and a call that drops a time past the default is not', () => {
  assert.deepEqual(raised(budgetChange(call("'LEFTOVER_GRACE_MS'"), call(null))), ['the test "test 4: a large run ends in time" names a larger budget: 2000 ms -> 20000 ms, a time of tests/numbers.ts that a test or the harness picks']);
  assert.deepEqual(raised(budgetChange(call("'LIMITS_RUN_MS'"), call(null))), []);
  assert.deepEqual(raised(budgetChange(call(null), call(null))), []);
});

test('question 95: the suite guard, a time named from parts of a string is read as the name they make', () => {
  assert.deepEqual(raised(budgetChange(call("'LIMITS_RUN_MS'"), call("'LIMITS_' + 'LARGE_RUN_MS'"))), ['the test "test 4: a large run ends in time" names a larger budget: 120000 ms -> 300000 ms, a time of tests/numbers.ts that a test or the harness picks']);
  assert.deepEqual(raised(budgetChange(call("'LIMITS_RUN_MS'"), call("`LIMITS_` + `LARGE_` + 'RUN_MS'"))), ['the test "test 4: a large run ends in time" names a larger budget: 120000 ms -> 300000 ms, a time of tests/numbers.ts that a test or the harness picks']);
  assert.deepEqual(raised(budgetChange(call("'LIMITS_LARGE_RUN_MS'"), call("'LIMITS_' + 'RUN_MS'"))), []);
});
