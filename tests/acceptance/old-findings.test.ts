import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, findingLines, git, read, write } from './helpers.ts';
import { bothWays, errorsOf, EXAMPLE, FOO, headOf, lawOf, lines, notesOf, onBranch, PARSE, parse, put, rulePath, typeOf, word } from './old-findings-shared.ts';

test('test 2040: a function that grew from 80 lines to 85 and a fourth unnamed number block, and the three old numbers are debt', async () => {
  await onBranch({ ...EXAMPLE, [PARSE]: parse(80, 3) }, async (repo) => {
    write(repo, PARSE, parse(85, 4));
    const run = await check(repo);
    assert.equal(run.stdout, lines(
      'lawcheck: FAIL  2 errors in 1 changed file (against main), 3 findings in debt',
      '',
      'src/orders/parse.ts:10  error[functions-stay-small]  the function parse holds 85 lines, and 60 may stand; 80 before this change',
      '  why:  A function read whole is changed safely.',
      'src/orders/parse.ts:41  error[named-numbers]  uses a number without a name',
      '  why:  A number without a name hides what it counts.',
      '',
      'next: fix src/orders/parse.ts:10',
    ));
    assert.equal(run.code, 1);
    const { change } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ debt, amount, before }) => [debt, amount, before]), [[false, 85, 80], [false, null, null], [true, null, null], [true, null, null], [true, null, null]]);
    assert.equal(change.summary.debt, 3);
  });
});

test('test 2040: at 80 lines and at 75 the same function passes, and --full lists what stands as debt', async () => {
  await onBranch({ ...EXAMPLE, [PARSE]: parse(80, 3) }, async (repo) => {
    for (const length of [80, 75]) {
      write(repo, PARSE, parse(length, 3, 'go'));
      const run = await check(repo);
      assert.deepEqual([run.stdout, run.code], ['lawcheck: PASS  1 changed file (against main), 4 findings in debt\n', 0], `${length} lines`);
      await bothWays(repo);
    }
    const full = await check(repo, '--full', '--base', 'main');
    assert.equal(full.stdout.split('\n')[2], 'debt (not from this change): 4 findings in 1 file');
    assert.equal(findingLines(full.stdout)[0], 'src/orders/parse.ts:10  warning[functions-stay-small]  the function parse holds 75 lines, and 60 may stand');
    assert.equal(full.code, 0);
  });
});

test('test 2041: of three equal findings that became four the one on a new line blocks, and of two that are left none does', async () => {
  await onBranch({ ...FOO, 'src/a.ts': lines('foo 1', 'foo 2', 'foo 3') }, async (repo) => {
    write(repo, 'src/a.ts', lines('foo 1', 'foo new', 'foo 2', 'foo 3'));
    const more = await check(repo);
    assert.deepEqual(errorsOf(more), ['src/a.ts:2  error[no-foo]  holds foo']);
    assert.equal(headOf(more), 'lawcheck: FAIL  1 error in 1 changed file (against main), 3 findings in debt');
    write(repo, 'src/a.ts', lines('foo 3', 'x', 'foo 1'));
    const fewer = await check(repo);
    assert.deepEqual([headOf(fewer), fewer.code], ['lawcheck: PASS  1 changed file (against main), 2 findings in debt', 0]);
  });
});

test('test 2043: everything in a new file is new, and the findings of a deleted file are gone', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\n', 'src/b.ts': 'x\n' }, async (repo) => {
    rmSync(join(repo, 'src/a.ts'));
    write(repo, 'src/c.ts', 'const other = foo;\n');
    const run = await check(repo);
    assert.deepEqual(errorsOf(run), ['src/c.ts:1  error[no-foo]  holds foo']);
    assert.equal(headOf(run), 'lawcheck: FAIL  1 error in 1 changed file (against main)');
  });
});

const BODY = lines('foo', 'const one = 1;', 'const two = 2;', 'const three = 3;', 'const four = 4;', 'const five = 5;');

test('test 2044: a moved and edited file keeps its old findings and no new one, unstaged, staged and committed alike', async () => {
  await onBranch({ ...FOO, 'src/a.ts': BODY }, async (repo) => {
    rmSync(join(repo, 'src/a.ts'));
    const answers: unknown[] = [];
    for (const [more, code] of [['', 0], ['foo again\n', 1]] as const) {
      write(repo, 'src/deep/b.ts', `${BODY.replace('two = 2', 'two = 22')}${more}`);
      for (const step of [[], ['add', '-A'], ['commit', '-q', '-m', 'moved']]) {
        if (step.length > 0) git(repo, ...step);
        const both = await bothWays(repo);
        assert.equal(both.code, code, `${more} after ${step.join(' ')}`);
        answers.push(both.change.findings.map(({ file, line, debt }) => [file, line, debt]));
      }
    }
    const old = ['src/deep/b.ts', 1, true];
    assert.deepEqual(answers, [[old], [old], [old], ...Array(3).fill([['src/deep/b.ts', 7, false], old])]);
  });
});

test('test 2045: a file moved to a type with more rules is stopped by those that did not bind it before', async () => {
  const law = lawOf({ 'no-foo': '', 'no-one': '' }, typeOf('loose', 'src/loose/**', ['no-foo']) + typeOf('tight', 'src/tight/**', ['no-foo', 'no-one']));
  await onBranch({ '.lawcheck/law.yaml': law, [rulePath('no-foo')]: word('foo'), [rulePath('no-one')]: word('one'), 'src/loose/a.ts': BODY }, async (repo) => {
    rmSync(join(repo, 'src/loose/a.ts'));
    write(repo, 'src/tight/a.ts', BODY);
    const { change, code } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ code: by, debt }) => [by, debt]), [['no-one', false], ['no-foo', true]]);
    assert.equal(code, 1);
  });
});

test('test 2046: where the law moved the paths of a type with its files, their old findings stay old', async () => {
  const law = (paths: string) => lawOf({ 'no-foo': '' }, typeOf('code', paths, ['no-foo']));
  await onBranch({ ...FOO, '.lawcheck/law.yaml': law('old/**'), 'old/a.ts': BODY, 'plain/c.ts': `${BODY}more\n` }, async (repo) => {
    for (const [from, to] of [['old/a.ts', 'new/a.ts'], ['plain/c.ts', 'new/c.ts']] as const) {
      write(repo, to, read(repo, from));
      rmSync(join(repo, from));
    }
    write(repo, '.lawcheck/law.yaml', law('new/**'));
    const { change } = await bothWays(repo);
    // The file that no type took at the base was never judged, so what stands in it is new.
    assert.deepEqual(change.findings.map(({ file, debt }) => [file, debt]), [['new/c.ts', false], ['new/a.ts', true]]);
  });
});

test('test 2047: code copied into a new file while the old one stays is new there', async () => {
  await onBranch({ ...FOO, 'src/a.ts': BODY }, async (repo) => {
    write(repo, 'src/b.ts', BODY);
    assert.deepEqual(errorsOf(await check(repo)), ['src/b.ts:1  error[no-foo]  holds foo']);
  });
});

test('test 2048: what a rule that comes with the change finds in old text is debt, and what it finds in a new line blocks', async () => {
  await onBranch({ ...FOO, 'src/a.ts': BODY }, async (repo) => {
    put(repo, { '.lawcheck/law.yaml': lawOf({ 'no-foo': '', 'no-one': '' }, typeOf('code', 'src/**', ['no-foo', 'no-one'])), [rulePath('no-one')]: word('one') });
    write(repo, 'src/a.ts', `${BODY}end\n`);
    assert.equal((await check(repo)).code, 0);
    write(repo, 'src/a.ts', `${BODY}one more\n`);
    assert.deepEqual(errorsOf(await check(repo)), ['src/a.ts:7  error[no-one]  holds one']);
  });
});

test('test 2050: the law of --law and of --law-from judges both texts', async () => {
  await onBranch({ ...FOO, 'src/a.ts': BODY }, async (repo) => {
    const other = { 'law.yaml': lawOf({ 'no-one': '' }, typeOf('code', 'src/**', ['no-one'])), 'rules/no-one.mjs': word('one') };
    for (const [path, content] of Object.entries(other)) write(repo, `drafts/${path}`, content);
    write(repo, 'src/a.ts', `${BODY}end\n`);
    for (const from of [['--law', 'drafts'], ['--law-from', 'main']]) {
      assert.match(headOf(await check(repo, ...from, '--base', 'main')), /^lawcheck: PASS .*, 1 finding in debt$/, from.join(' '));
    }
    write(repo, 'src/a.ts', `${BODY}foo one\n`);
    assert.deepEqual(errorsOf(await check(repo, '--law', 'drafts', '--base', 'main')), ['src/a.ts:7  error[no-one]  holds one']);
    assert.deepEqual(errorsOf(await check(repo, '--law-from', 'main', '--base', 'main')), ['src/a.ts:7  error[no-foo]  holds foo']);
  });
});

test('test 2058: a finding whose waiver the change took away blocks, and so does a second one that a waiver at the base covered', async () => {
  const waived = 'foo // lawcheck-waive no-foo -- kept\n';
  await onBranch({ ...FOO, 'src/a.ts': `${waived}const one = 1;\n` }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\nconst one = 1;\n');
    assert.deepEqual(errorsOf(await check(repo)), ['src/a.ts:1  error[no-foo]  holds foo']);
    write(repo, 'src/a.ts', `${waived}const one = 1;\nfoo\n`);
    assert.deepEqual(errorsOf(await check(repo)), ['src/a.ts:3  error[no-foo]  holds foo']);
  });
});

test('test 2058: a broken or unused waiver that the base held is debt, and the same one in a second place is not', async () => {
  const marker = ['lawcheck', 'waive'].join('-');
  const bad = [`// ${marker} no-bar -- no such rule`, `// ${marker} plain`, `x // ${marker} plain -- unused`];
  const law = { '.lawcheck/law.yaml': lawOf({ plain: '' }, typeOf('code', 'src/**', ['plain'])), [rulePath('plain')]: word('foo') };
  await onBranch({ ...law, 'src/a.ts': lines(...bad) }, async (repo) => {
    write(repo, 'src/a.ts', lines('y', ...bad));
    const old = await check(repo);
    assert.deepEqual([headOf(old), old.code], ['lawcheck: PASS  1 changed file (against main), 3 findings in debt, 1 waiver', 0]);
    write(repo, 'src/a.ts', lines('y', ...bad, ...bad));
    assert.equal(headOf(await check(repo)), 'lawcheck: FAIL  2 errors, 1 warning in 1 changed file (against main), 3 findings in debt, 2 waivers');
  });
});

test('test 2101: a waiver that dropped a finding at the base and drops none today is new', async () => {
  const waiver = '// lawcheck-waive plain -- kept\n';
  const law = { '.lawcheck/law.yaml': lawOf({ plain: '' }, typeOf('code', 'src/**', ['plain'])), [rulePath('plain')]: word('foo') };
  await onBranch({ ...law, 'src/a.ts': `foo ${waiver}` }, async (repo) => {
    write(repo, 'src/a.ts', `bar ${waiver}`);
    assert.equal(headOf(await check(repo)), 'lawcheck: PASS  1 warning in 1 changed file (against main), 1 waiver');
  });
});

test('test 2059: --strict makes an error of the old finding of a changed file, and a check of named files counts every finding', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\n' }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\nend\n');
    const strict = await check(repo, '--strict', '--base', 'main');
    assert.deepEqual([headOf(strict), strict.code], ['lawcheck: FAIL  1 changed file (against main), 1 error in debt', 1]);
    const named = await check(repo, 'src/a.ts');
    assert.deepEqual([errorsOf(named).length, named.code], [1, 1]);
    const none = await check(repo, '--json');
    assert.deepEqual([JSON.parse(none.stdout).scope.base, none.code], [null, 1]);
  });
});

test('test 2068: a file under required that had no type at the base is debt when the change edits or moves it, and a new one blocks', async () => {
  const law = lawOf({ 'no-foo': '' }, typeOf('code', 'src/code/**', ['no-foo'])).replace('types:', 'required: ["src/**"]\ntypes:');
  await onBranch({ ...FOO, '.lawcheck/law.yaml': law, 'src/a.ts': BODY, 'src/b.ts': `${BODY}b\n` }, async (repo) => {
    write(repo, 'src/a.ts', `${BODY}end\n`);
    rmSync(join(repo, 'src/b.ts'));
    write(repo, 'src/moved/b.ts', `${BODY}b\n`);
    write(repo, 'src/new.ts', 'x\n');
    const { change, code } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ file, debt }) => [file, debt]), [['src/new.ts', false], ['src/a.ts', true], ['src/moved/b.ts', true]]);
    assert.equal(code, 1);
  });
});

test('test 2070: two amounts that print alike are one amount, so no error says that 80 lines were 80 before', async () => {
  const rule = "export function check({ files: [file] }) {\n  return [{ amount: Number(file.lines[0]), message: 'measures {amount}' }];\n}\n";
  await onBranch({ ...FOO, [rulePath('no-foo')]: rule, 'src/a.ts': '80\n' }, async (repo) => {
    write(repo, 'src/a.ts', '80.00000000000001\n');
    assert.equal((await check(repo)).code, 0);
    write(repo, 'src/a.ts', '80.0001\n');
    assert.deepEqual(errorsOf(await check(repo)), ['src/a.ts  error[no-foo]  measures 80.0001; 80 before this change']);
    assert.deepEqual(notesOf(await check(repo)), []);
  });
});

test('test 2095: of a file split in two only one part keeps the old findings, and of two swapped files the one that had none is stopped', async () => {
  await onBranch({ ...FOO, 'src/a.ts': BODY + BODY, 'src/x.ts': BODY, 'src/y.ts': 'plain\n' }, async (repo) => {
    rmSync(join(repo, 'src/a.ts'));
    put(repo, { 'src/b.ts': BODY, 'src/c.ts': BODY, 'src/x.ts': 'plain\n', 'src/y.ts': BODY });
    const { change } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ file, debt }) => [file, debt]), [['src/c.ts', false], ['src/y.ts', false], ['src/b.ts', true]]);
  });
});

test('test 2096: a file renamed by the case of a letter keeps its old findings and no new one', async () => {
  await onBranch({ ...FOO, 'src/a.ts': BODY }, async (repo) => {
    git(repo, 'mv', 'src/a.ts', 'src/A.ts');
    assert.equal((await check(repo)).code, 0);
    write(repo, 'src/A.ts', `${BODY}foo\n`);
    assert.deepEqual(errorsOf(await check(repo)), ['src/A.ts:7  error[no-foo]  holds foo']);
  });
});

test('test 2097: an amount below zero that rose blocks, one that fell passes, and an amount on one side alone is another finding', async () => {
  const rule = "export function check({ files: [file] }) {\n  const n = Number(file.lines[0]);\n  return [{ ...(n > 10 ? {} : { amount: n }), message: 'too much' }];\n}\n";
  await onBranch({ ...FOO, [rulePath('no-foo')]: rule, 'src/a.ts': '-5\n' }, async (repo) => {
    for (const [now, errors] of [['-8', []], ['-3', ['src/a.ts  error[no-foo]  too much; -5 before this change']], ['11', ['src/a.ts  error[no-foo]  too much']]] as const) {
      write(repo, 'src/a.ts', `${now}\n`);
      assert.deepEqual(errorsOf(await check(repo)), errors, now);
    }
  });
});

test('test 2098: one more finding among a thousand equal ones blocks', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\n'.repeat(1000) }, async (repo) => {
    write(repo, 'src/a.ts', 'foo\n'.repeat(1001));
    const run = await check(repo);
    assert.deepEqual([errorsOf(run), headOf(run)], [['src/a.ts:1001  error[no-foo]  holds foo'], 'lawcheck: FAIL  1 error in 1 changed file (against main), 1000 findings in debt']);
  });
});

const REQUIRED = (types: string): string => lawOf({ 'no-foo': '' }, types).replace('types:', 'required: ["src/**"]\ntypes:');

test('test 2102: a file that a change takes out of the reach of its type and edits or moves blocks as untyped, and one that had no type is debt', async () => {
  const before = REQUIRED(typeOf('code', 'src/{a,b}.ts', ['no-foo']));
  const now = REQUIRED(typeOf('code', 'src/other/**', ['no-foo']));
  await onBranch({ ...FOO, '.lawcheck/law.yaml': before, 'src/a.ts': BODY, 'src/b.ts': `${BODY}b\n`, 'src/c.ts': 'c\n' }, async (repo) => {
    rmSync(join(repo, 'src/b.ts'));
    put(repo, { '.lawcheck/law.yaml': now, 'src/a.ts': `${BODY}foo\n`, 'src/deep/b.ts': `${BODY}b\n`, 'src/c.ts': 'c\nend\n' });
    const { change, code } = await bothWays(repo);
    assert.deepEqual(change.findings.map(({ file, code: by, debt }) => [file, by, debt]), [['src/a.ts', 'untyped-file', false], ['src/deep/b.ts', 'untyped-file', false], ['src/c.ts', 'untyped-file', true]]);
    assert.equal(code, 1);
    // The law that is named measures both texts, so under it all three were without a type before.
    write(repo, 'drafts/law.yaml', now);
    write(repo, 'drafts/rules/no-foo.mjs', word('foo'));
    assert.deepEqual(errorsOf(await check(repo, '--law', 'drafts', '--base', 'main')), []);
  });
});

test('test 2102: where the law of the base cannot be read, an untyped file is not called old, and a note says why', async () => {
  await onBranch({ ...FOO, '.lawcheck/law.yaml': 'types: 7\n', 'src/a.ts': 'a\n' }, async (repo) => {
    put(repo, { '.lawcheck/law.yaml': REQUIRED(typeOf('code', 'src/other/**', ['no-foo'])), 'src/a.ts': 'a\nend\n' });
    const run = await check(repo);
    assert.equal(errorsOf(run).length, 1, run.stdout);
    assert.equal(notesOf(run).at(-1), 'note: Lawcheck cannot read the law of the base, which says whether src/a.ts had a type, so the findings there count as new');
  });
});

test('test 2104: a number that a rule writes into its message fails when it falls too, and one note names the way out', async () => {
  const rule = "export function check({ files: [file] }) {\n  return [{ message: `holds ${file.lines.length} lines, and 2 may stand` }];\n}\n";
  await onBranch({ ...FOO, [rulePath('no-foo')]: rule, 'src/a.ts': lines('1', '2', '3', '4'), 'src/b.ts': lines('1', '2', '3', '4') }, async (repo) => {
    put(repo, { 'src/a.ts': lines('1', '2', '3'), 'src/b.ts': lines('1', '2', '3') });
    const run = await check(repo);
    assert.deepEqual([errorsOf(run).length, run.code], [2, 1]);
    assert.deepEqual(notesOf(run), ['note: no-foo finds what the base held but for a number in the message, which counts as new; the rule can give that number as amount, and then a smaller one passes (lawcheck docs script-rules)']);
    write(repo, rulePath('no-foo'), rule.replace('{ message: `holds ${file.lines.length}', '{ amount: file.lines.length, message: `holds {amount}'));
    assert.equal((await check(repo)).code, 0);
  });
});
