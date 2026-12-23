import { rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_RULE_MS } from '../numbers.ts';
import { check, git, startLawcheck, write } from './helpers.ts';
import { bothWays, errorsOf, FOO, headOf, lines, notesOf, onBranch, put, rulePath, word } from './old-findings-shared.ts';

const RULE = rulePath('no-foo');
const NO_HEADER = "export function check({ files: [file] }) {\n  return file.text.includes('header') ? [] : [{ message: 'has no header' }];\n}\n";

test('test 2061: the old text of a file that a filter keeps in another form is not compared, whether today or the base names the filter', async () => {
  const attributes = '*.ts filter=swap\n';
  for (const later of [attributes, '']) {
    await onBranch({ ...FOO, [RULE]: NO_HEADER }, async (repo) => {
      git(repo, 'checkout', '-q', 'main');
      for (const side of ['clean', 'smudge']) git(repo, 'config', `filter.swap.${side}`, 'tr a-z n-za-m');
      put(repo, { '.gitattributes': attributes, 'src/a.ts': 'header\none\n' });
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'filtered');
      git(repo, 'checkout', '-q', '-B', 'work');
      // git holds the letters swapped, so its bytes have no header, though the file always had one.
      assert.equal(git(repo, 'show', 'main:src/a.ts'), 'urnqre\nbar\n');
      put(repo, { '.gitattributes': later, 'src/a.ts': 'one\ntwo\n' });
      const run = await check(repo);
      assert.deepEqual(errorsOf(run), ['src/a.ts  error[no-foo]  has no header'], run.stdout);
      assert.deepEqual(notesOf(run), ['note: git keeps the old text of src/a.ts in another form, by a filter, ident or an encoding in .gitattributes, so the findings there count as new']);
    });
  }
});

test('test 2061: so is the old text of a file with ident, which git holds with its $Id$ not filled in', async () => {
  const rule = "export function check({ files: [file] }) {\n  return file.text.includes('$Id$') ? [{ message: 'has an empty Id' }] : [];\n}\n";
  await onBranch({ ...FOO, [RULE]: rule, '.gitattributes': '*.ts ident\n', 'src/a.ts': '// $Id$\n' }, async (repo) => {
    write(repo, 'src/a.ts', '// $Id$\nend\n');
    const run = await check(repo);
    assert.deepEqual([errorsOf(run).length, notesOf(run).length], [1, 1], run.stdout);
  });
});

test('test 2062: a file that git checks out with other line endings keeps its old findings, and one about the endings themselves is new', async () => {
  const rule = "export function check({ files: [file] }) {\n  const ends = file.text.includes('\\r\\n') ? [{ message: 'ends its lines with CRLF' }] : [];\n  return [...ends, ...file.lines.flatMap((text, at) => (text === 'foo' ? [{ line: at + 1, message: 'is foo' }] : []))];\n}\n";
  await onBranch({ ...FOO, [RULE]: rule, '.gitattributes': '*.ts text\n', 'src/a.ts': 'foo\nfoo\n' }, async (repo) => {
    git(repo, 'config', 'core.autocrlf', 'true');
    write(repo, 'src/a.ts', 'foo\r\nend\r\nfoo\r\n');
    const run = await check(repo);
    assert.deepEqual(errorsOf(run), ['src/a.ts  error[no-foo]  ends its lines with CRLF']);
    assert.match(headOf(run), /2 findings in debt$/);
  });
});

test('test 2063: a link and a submodule at the base have no old text, so what stands in the file that took their place is new', async () => {
  await onBranch({ ...FOO, 'src/keep.ts': 'x\n' }, async (repo) => {
    git(repo, 'checkout', '-q', 'main');
    // git holds the target of a link as its bytes, which the rule would find.
    symlinkSync('foo', join(repo, 'src/link.ts'));
    git(repo, 'add', '-A');
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${git(repo, 'rev-parse', 'HEAD').trim()},src/sub.ts`);
    git(repo, 'commit', '-q', '-m', 'link and submodule');
    git(repo, 'checkout', '-q', '-B', 'work');
    for (const path of ['src/link.ts', 'src/sub.ts']) rmSync(join(repo, path), { recursive: true, force: true });
    put(repo, { 'src/link.ts': 'foo\n', 'src/sub.ts': 'foo\n' });
    git(repo, 'add', '-A');
    assert.deepEqual(errorsOf(await check(repo)), ['src/link.ts:1  error[no-foo]  holds foo', 'src/sub.ts:1  error[no-foo]  holds foo']);
  });
});

test('test 2064: a clone without the old text of a file says so and counts its findings as new', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\n', 'src/b.ts': 'foo\nb\n' }, async (repo) => {
    put(repo, { 'src/a.ts': 'foo\nend\n', 'src/b.ts': 'foo\nb\nend\n' });
    git(repo, 'commit', '-q', '-a', '-m', 'change');
    const id = git(repo, 'rev-parse', 'main:src/a.ts').trim();
    rmSync(join(repo, '.git/objects', id.slice(0, 2), id.slice(2)), { force: true });
    const run = await check(repo);
    assert.deepEqual(errorsOf(run), ['src/a.ts:1  error[no-foo]  holds foo'], run.stdout);
    assert.deepEqual(notesOf(run), ['note: this clone does not hold the old text of src/a.ts, so the findings there count as new']);
    assert.match(headOf(run), /1 finding in debt$/);
  });
});

test('test 2065: a file that was binary has only new findings, and one that was over 16 MiB has too, which a note says', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\0\n', 'src/b.ts': `foo\n${`${'x'.repeat(1023)}\n`.repeat(16 * 1024)}` }, async (repo) => {
    put(repo, { 'src/a.ts': 'foo\n', 'src/b.ts': 'foo\n' });
    const run = await check(repo);
    assert.equal(errorsOf(run).length, 2, run.stdout);
    assert.deepEqual(notesOf(run), ['note: the old text of src/b.ts holds more than 16 MiB, so the findings there count as new']);
  });
});

test('test 2051: a rule that runs out of time on the old text alone ends no run either', async () => {
  const rule = `export function check({ files: [file] }) {\n  while (file.text.includes('boom')) {}\n  return file.text.includes('foo') ? [{ message: 'holds foo' }] : [];\n}\n`;
  await onBranch({ ...FOO, [RULE]: rule, 'src/a.ts': 'foo\nboom\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\n');
    const run = await startLawcheck(repo, ['check', '--base', 'main'], { limits: { ruleMs: TEST_RULE_MS } }).ended;
    assert.deepEqual([errorsOf(run), run.code], [['src/a.ts  error[no-foo]  holds foo'], 1]);
    assert.deepEqual(notesOf(run), ['note: no-foo ran out of time on the old text of src/a.ts, so its findings there count as new']);
  });
});

test('test 2074: old texts with more findings than a run may hold end no run, and nothing in them counts as old', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\n'.repeat(200_001), 'src/b.ts': 'foo\n' }, async (repo) => {
    put(repo, { 'src/a.ts': 'foo\n', 'src/b.ts': 'foo\nend\n' });
    const run = await check(repo);
    assert.equal(errorsOf(run).length, 2, run.stdout);
    assert.deepEqual(notesOf(run), ['note: the old texts hold more findings than one run may, those of src/a.ts and src/b.ts among them, so the findings there count as new']);
  });
});

test('test 2044: a file moved within a law that lies below the top of the work tree keeps its old findings', async () => {
  const below = Object.fromEntries(Object.entries({ ...FOO, 'src/a.ts': lines('foo', 'one', 'two', 'three') }).map(([path, content]) => [`pkg/${path}`, content]));
  await onBranch(below, async (repo) => {
    git(repo, 'mv', 'pkg/src/a.ts', 'pkg/src/b.ts');
    const { change, code } = await bothWays(join(repo, 'pkg'));
    assert.deepEqual([change.findings.map(({ file, debt }) => [file, debt]), code], [[['src/b.ts', true]], 0]);
  });
});

test('test 2048: a rule file that the change loosens or tightens judges both texts', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\nbar\n' }, async (repo) => {
    put(repo, { [RULE]: word('bar'), 'src/a.ts': 'foo\nbar\nfoo\n' });
    assert.deepEqual([(await check(repo)).code, headOf(await check(repo)).endsWith('1 finding in debt')], [0, true]);
  });
});
