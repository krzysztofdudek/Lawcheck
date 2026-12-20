import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, baseRepo, fixtureConfig, sh } from './fixture.ts';
import { judge, type Report } from './guard.ts';

const CODES = [
  '# Codes',
  '',
  '| Code | Kind | When | Why |',
  '|---|---|---|---|',
  '| `usage` | exit 2 | the command line breaks its usage line | the tool does only what its usage line says |',
  '| `no-git` | exit 2 | git cannot give the files | the files come from git |',
  '',
  '## Notes',
  '',
  '| Text | When | Fix |',
  '|---|---|---|',
  '| a note | always | none |',
  '',
  '```',
  '| Code | Kind |',
  '|---|---|',
  '| `in-a-fence` | exit 2 |',
  '```',
  '',
].join('\n');

const FIELDS = [
  '# JSON',
  '',
  '## one/0',
  '',
  '| Field | Value |',
  '|---|---|',
  '| `result` | pass or fail |',
  '| `path` | the path |',
  '| `path` | the path again |',
  '',
  '## two/0',
  '',
  '| Field | Value |',
  '|---|---|',
  '| `result` | the result of two |',
  '',
].join('\n');

function tablesChange(codes: string, fields: string, was = FIELDS): Report {
  const repo = baseRepo({ ...BASE, 'docs/codes.md': CODES, 'docs/json.md': was });
  try {
    writeFileSync(join(repo.dir, 'docs/codes.md'), codes);
    writeFileSync(join(repo.dir, 'docs/json.md'), fields);
    sh(repo.dir, ['commit', '-q', '--allow-empty', '-a', '-m', 'the tables change']);
    return judge(repo.dir, { base: 'main', head: 'work' }, fixtureConfig(), '2026-11-15');
  } finally {
    repo.done();
  }
}

const promises = (report: Report): string[] => report.findings.filter((f) => f.kind === 'promise-changed').map((f) => f.subject);

test('question 95: the suite guard, a changed or removed row of the code table of docs/codes.md or of a field table of docs/json.md is promise-changed, the owner\'s kind, and an added row is not', () => {
  assert.deepEqual(promises(tablesChange(CODES, FIELDS)), []);
  assert.deepEqual(promises(tablesChange(CODES.replace('| `no-git` | exit 2 | git cannot give the files | the files come from git |', '$&\n| `new-code` | exit 2 | a new one | because |'), FIELDS.replace('| `result` | pass or fail |', '| `result` | pass or fail |\n| `extra` | an added field |'))), []);
  const changed = tablesChange(CODES.replace('the command line breaks its usage line', 'the command line is wrong'), FIELDS);
  assert.deepEqual(promises(changed), ['docs/codes.md row usage under "Codes"']);
  const finding = changed.findings.find((f) => f.kind === 'promise-changed')!;
  assert.equal(finding.cleared, false);
  assert.equal(finding.needsBase, true);
  assert.match(finding.needs!, / \| owner \|$/);
  assert.deepEqual(promises(tablesChange(CODES.replace(/\| `no-git`.*\n/, ''), FIELDS)), ['docs/codes.md row no-git under "Codes"']);
  assert.deepEqual(promises(tablesChange(CODES, FIELDS.replace('| `result` | the result of two |', '| `result` | another result of two |'))), ['docs/json.md row result under "two/0"']);
  assert.deepEqual(promises(tablesChange(CODES, FIELDS.replace('the path again', 'the same path'))), ['docs/json.md row path under "one/0"']);
  assert.deepEqual(promises(tablesChange(CODES.replace('| a note | always | none |', '| a note | never | none |').replace('| `in-a-fence` | exit 2 |', '| `in-a-fence` | exit 1 |'), FIELDS)), ['docs/codes.md block 1 under "Notes"']);
});

test('question 95: the suite guard, the approval hash of a changed row covers the row as it is now', () => {
  const one = tablesChange(CODES.replace('the files come from git', 'git gives the files'), FIELDS);
  const two = tablesChange(CODES.replace('the files come from git', 'git gives the files and the change'), FIELDS);
  assert.notEqual(one.findings.find((f) => f.kind === 'promise-changed')!.approves, two.findings.find((f) => f.kind === 'promise-changed')!.approves);
});

const EXPLAIN = [
  '# JSON',
  '',
  '## explain/0',
  '',
  '| Field | Value |',
  '|---|---|',
  '| `path` | the path of a file |',
  '',
  'Between the tables.',
  '',
  '| Field | Value |',
  '|---|---|',
  '| `path` | the path of a node |',
  '',
  'Again.',
  '',
  '| Field | Value |',
  '|---|---|',
  '| `path` | the path of a type |',
  '',
].join('\n');

test('question 95: the suite guard, a table or a row added among rows with the same first cell and heading is no weakening, and a changed or removed one of them is', () => {
  const inserted = EXPLAIN.replace('Between the tables.', 'Between the tables.\n\n| Field | Value |\n|---|---|\n| `path` | a path that is new |');
  assert.deepEqual(promises(tablesChange(CODES, inserted, EXPLAIN)), []);
  const first = EXPLAIN.replace('Between the tables.', 'A table before the second.\n\n| Field | Value |\n|---|---|\n| `extra` | a field that is new |\n| `path` | a path that is new |\n\nBetween the tables.');
  assert.deepEqual(promises(tablesChange(CODES, first, EXPLAIN)), []);
  assert.deepEqual(promises(tablesChange(CODES, EXPLAIN.replace('the path of a node', 'the path of a symbol'), EXPLAIN)), ['docs/json.md row path under "explain/0"']);
  assert.deepEqual(promises(tablesChange(CODES, EXPLAIN.replace('| `path` | the path of a node |\n', ''), EXPLAIN)), ['docs/json.md row path under "explain/0"']);
});
