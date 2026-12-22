import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, baseRepo, fixtureConfig, sh } from './fixture.ts';
import { judge, render, type Report } from './guard.ts';

const LIMIT_CODE = BASE['src/output.ts']!;

function moveLimit(files: { [path: string]: string | null }, changed: { [field: string]: string } = {}): Report {
  const entries = JSON.parse(BASE['tests/sabotage/list.json']!) as Array<{ id: string }>;
  const moved = entries.map((e) => (e.id === 'limit-50' ? { ...e, file: 'src/lines.ts', ...changed } : e));
  const repo = baseRepo();
  try {
    for (const [path, text] of Object.entries({ ...files, 'tests/sabotage/list.json': `${JSON.stringify(moved, null, 2)}\n` })) {
      if (text === null) rmSync(join(repo.dir, path));
      else writeFileSync(join(repo.dir, path), text);
    }
    sh(repo.dir, ['add', '-A']);
    sh(repo.dir, ['commit', '-q', '-m', 'the limit moves']);
    return judge(repo.dir, { base: 'main', head: 'work' }, fixtureConfig(), '2026-11-15');
  } finally {
    repo.done();
  }
}

test('question 95: the suite guard, a sabotage entry that follows its code to another file passes with no row, and one whose find text stays in the old file, is missing in the new one or occurs there twice is refused', () => {
  const left = "export { lines } from './lines.ts';\n";
  for (const old of [null, left]) {
    const report = moveLimit({ 'src/output.ts': old, 'src/lines.ts': LIMIT_CODE });
    assert.deepEqual(report.findings, [], render(report));
    assert.equal(report.passed, true, render(report));
  }
  const refused: Array<[{ [path: string]: string | null }, string]> = [
    [{ 'src/lines.ts': LIMIT_CODE }, 'src/output.ts still holds its find text'],
    [{ 'src/output.ts': left, 'src/lines.ts': LIMIT_CODE.replace('50', '60') }, 'its find text occurs 0 times in src/lines.ts, not once'],
    [{ 'src/output.ts': null }, 'its find text occurs 0 times in src/lines.ts, not once'],
    [{ 'src/output.ts': left, 'src/lines.ts': LIMIT_CODE + LIMIT_CODE.replace('lines', 'more') }, 'its find text occurs 2 times in src/lines.ts, not once'],
  ];
  for (const [files, why] of refused) {
    const report = moveLimit(files);
    assert.equal(report.passed, false, why);
    assert.deepEqual(report.findings.map((f) => [f.kind, f.subject, f.cleared]), [['sabotage-changed', 'limit-50', false]], render(report));
    assert.ok(report.findings[0]!.detail.endsWith(`; it does not only follow its code to another file: ${why}`), report.findings[0]!.detail);
  }
});

test('question 95: the suite guard, a sabotage entry that follows its code to another file and also changes its find, its replace or its test still needs its row', () => {
  for (const changed of [{ find: 'limit = 50;' }, { replace: 'const limit = 49;' }, { killedBy: 'test 1: nothing changed' }]) {
    const report = moveLimit({ 'src/output.ts': null, 'src/lines.ts': LIMIT_CODE }, changed);
    assert.equal(report.passed, false, JSON.stringify(changed));
    assert.deepEqual(report.findings.map((f) => [f.kind, f.subject, f.cleared]), [['sabotage-changed', 'limit-50', false]], render(report));
    assert.ok(report.findings[0]!.detail.endsWith('; it does not only follow its code to another file: more than its file changed'), report.findings[0]!.detail);
  }
});
