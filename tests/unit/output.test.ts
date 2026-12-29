import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReport as madeReport } from '../../dist/output/check.js';
import { renderErrors as madeErrors } from '../../dist/output/errors.js';
import { plural } from '../../dist/core/text/numbers.js';

const hide = (text: string) => text;
const renderReport = (report: Parameters<typeof madeReport>[0], json: boolean) => madeReport(report, { json, hide });
const renderErrors = (errors: Parameters<typeof madeErrors>[0], json: boolean, { command = 'check', limit = Infinity, calls = 0 }: { command?: string | null; limit?: number; calls?: number } = {}) => madeErrors(errors, { json, hide, command, limit, calls });

function finding(file: string, line: number | undefined, debt = false) {
  const f: Record<string, unknown> = { code: 'r', rule: 'r', severity: debt ? 'warning' : 'error', debt, file, type: 't', message: 'm', why: 'w' };
  if (line !== undefined) f.line = line;
  return f as never;
}

test('check-slice §6: a count of 1 takes the singular', () => {
  assert.equal(plural(1, 'changed file'), '1 changed file');
  assert.equal(plural(0, 'waiver'), '0 waivers');
});

test('check-slice §6: a whole-file finding prints its file alone, and why follows the first finding of a code', () => {
  const text = renderReport({ mode: 'change', base: 'main', changed: 2, findings: [finding('a.ts', undefined), finding('b.ts', 3)], debt: [], waivers: [] }, false);
  assert.equal(text, ['lawcheck: FAIL  2 errors in 2 changed files (against main)', '', 'a.ts  error[r]  m', '  why:  w', 'b.ts:3  error[r]  m', '', 'next: fix a.ts', ''].join('\n'));
});

test('check-slice §6: without a base the first line says every file counts as changed', () => {
  const text = renderReport({ mode: 'change', base: null, changed: 1, findings: [], debt: [], waivers: [] }, false);
  assert.equal(text, 'lawcheck: PASS  1 file (no base: every file counts as changed)\n');
});

test('check-slice §6: one more finding takes the singular', () => {
  const findings = Array.from({ length: 51 }, (_, i) => ({ ...finding('a.ts', i + 1), severity: 'warning' }) as never);
  const text = renderReport({ mode: 'change', base: 'main', changed: 1, findings, debt: [], waivers: [] }, false);
  assert.ok(text.includes('\n... 1 more warning (--json lists all)\n'));
});

test('check-slice §6: a whole-file finding has no line in JSON, and a passing run has no next', () => {
  const document = JSON.parse(renderReport({ mode: 'full', base: null, changed: 1, findings: [], debt: [finding('a.ts', undefined, true)], waivers: [] }, true));
  assert.equal('line' in document.findings[0], false);
  assert.deepEqual(document.scope, { mode: 'full', base: null, files: 1, law_changed: false, law: null });
  assert.equal(document.next, null);
  assert.equal(document.result, 'pass');
});

test('check-slice §6: exit 2 prints a lawcheck-error/1 document with null places', () => {
  const document = JSON.parse(renderErrors([{ code: 'usage', file: null, line: null, message: 'x' }], true));
  assert.equal(document.schema, 'lawcheck-error/1');
  assert.deepEqual(Object.keys(document.errors[0]), ['code', 'file', 'line', 'message', 'why']);
  assert.equal(document.next.text, 'run lawcheck check as its usage line says: lawcheck check --help');
  assert.equal(document.next.command, 'lawcheck check --help');
});

test('reviewer-slice §8: the reviewer calls end the first line, in both forms, and reviews stand before next in JSON', () => {
  const reviews = { missing: 0, calls_made: 1, passes_recorded: 1 };
  assert.equal(renderReport({ mode: 'change', base: 'main', changed: 1, findings: [], debt: [], waivers: [], reviews, next: null }, false), 'lawcheck: PASS  1 changed file (against main), 1 reviewer call\n');
  assert.equal(
    renderReport({ mode: 'full', base: 'main', changed: 0, findings: [], debt: [], waivers: [], reviews: { ...reviews, calls_made: 2 }, next: null }, false),
    'lawcheck: PASS  nothing changed against main, 2 reviewer calls\n\ndebt (not from this change): none\n',
  );
  const document = JSON.parse(renderReport({ mode: 'change', base: 'main', changed: 1, findings: [finding('a.ts', 1)], debt: [], waivers: [], reviews, next: { command: 'c', text: 'c  (1 reviewer call)' } }, true));
  assert.deepEqual(Object.keys(document), ['schema', 'result', 'scope', 'summary', 'findings', 'waivers', 'unresolved', 'reviews', 'next']);
  assert.deepEqual(document.next, { command: 'c', text: 'c  (1 reviewer call)' });
});

test('S3-9: an error that follows reviewer calls says how many, after the count of errors and before next', () => {
  const calls = [{ code: 'reviewer-unreachable', file: 'src/a.ts', line: null, message: 'm', next: 'again' }];
  assert.equal(renderErrors(calls, false, { command: 'check', limit: Infinity, calls: 1 }).split('\n')[0], 'lawcheck: ERROR  1 error, 1 reviewer call');
  assert.equal(JSON.parse(renderErrors(calls, true, { command: 'check', limit: Infinity, calls: 3 })).calls_made, 3);
  assert.equal('calls_made' in JSON.parse(renderErrors(calls, true, { command: 'check', limit: Infinity, calls: 0 })), false);
  assert.deepEqual(Object.keys(JSON.parse(renderErrors(calls, true, { command: 'check', limit: Infinity, calls: 3 }))), ['schema', 'result', 'errors', 'findings', 'calls_made', 'next']);
});

test('check-slice §6: an error may carry its own next', () => {
  const text = renderErrors([{ code: 'too-many-reviews', file: null, line: null, message: 'm', next: 'ask first' }], false);
  assert.ok(text.endsWith('\nnext: ask first\n'));
  assert.ok(text.includes('  why:  reviewer.max_calls bounds what one run spends\n'));
});
