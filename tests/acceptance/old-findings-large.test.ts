import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Doors } from '../../dist/app/run.js';
import { Stop, tooManyNodes } from '../../dist/core/report/errors.js';
import { inside } from '../unit/run-inside.ts';
import { check, GIT_ENV, write } from './helpers.ts';
import { errorsOf, headOf, lawOf, lines, notesOf, onBranch, rulePath, typeOf, word } from './old-findings-shared.ts';

const MiB = 1024 * 1024;
const TREE = "export async function check({ files: [file] }) {\n  const { root } = await file.tree();\n  return root === null ? [] : root.children.filter(({ type }) => type === 'expression_statement').map(({ line }) => ({ line, message: 'a call at the top' }));\n}\n";

test('test 2156: a file over 1 MiB and one over 8 MiB keep their old findings as debt, by a rule on the text, one on the tree and may_use, and a new one in them blocks', async () => {
  const pad = (size: number) => `/*${'x'.repeat(size)}*/`;
  const text = (size: number, ...more: string[]) => lines("import { b } from '../lib/b.js';", pad(size), 'foo(b);', ...more);
  const law = lawOf({ 'no-foo': '', 'no-call': '' }, `${typeOf('code', 'src/**', ['no-foo', 'no-call'], '    may_use: [code]\n')}  lib:\n    paths: ["lib/**"]\n`);
  const files = { '.lawcheck/law.yaml': law, [rulePath('no-foo')]: word('foo'), [rulePath('no-call')]: TREE, 'lib/b.ts': 'export const b = 1;\n', 'src/heavy.ts': text(MiB), 'src/large.ts': text(8 * MiB) };
  await onBranch(files, async (repo) => {
    write(repo, 'src/heavy.ts', text(MiB, 'export const c = 1;'));
    write(repo, 'src/large.ts', text(8 * MiB, 'export const c = 1;'));
    const kept = await check(repo, '--base', 'main');
    assert.equal(headOf(kept), 'lawcheck: PASS  2 changed files (against main), 6 findings in debt');
    assert.deepEqual([kept.code, notesOf(kept)], [0, []]);
    write(repo, 'src/large.ts', text(8 * MiB, 'foo(1);'));
    const added = await check(repo, '--base', 'main');
    assert.equal(added.code, 1);
    assert.deepEqual(errorsOf(added), ['src/large.ts:4  error[no-call]  a call at the top', 'src/large.ts:4  error[no-foo]  holds foo']);
  });
});

test('test 2157: an old text that does not fit in the memory left ends no run, its findings count as new, and the old findings of the files beside it stay old', async () => {
  const files = { '.lawcheck/law.yaml': lawOf({ 'no-foo': '' }, typeOf('code', 'src/**', ['no-foo'])), [rulePath('no-foo')]: word('foo'), 'src/a.ts': lines('foo'), 'src/big.ts': lines('foo'), 'src/c.ts': lines('foo') };
  await onBranch(files, async (repo) => {
    for (const name of ['a', 'big', 'c']) write(repo, `src/${name}.ts`, lines('foo', 'bar'));
    let opened = 0;
    // The runners of the old texts are opened after those of the texts of today.
    const noRoom = ({ rules }: Doors): Partial<Doors> => ({
      rules: {
        ...rules,
        open: (limit) => {
          const runners = rules.open(limit);
          if (++opened === 1) return runners;
          const judge: typeof runners.judge = async (tasks) => {
            if (tasks.some(({ run }) => run.files.some(({ path }) => path === 'src/big.ts'))) throw new Stop([tooManyNodes('reading the tree of src/big.ts for the script rule no-foo', 'src/big.ts', 9)]);
            return runners.judge(tasks);
          };
          return { ...runners, judge };
        },
      },
    });
    const { code, stdout } = await inside(repo, ['check', '--base', 'main'], GIT_ENV, noRoom);
    const run = { code, stdout } as Awaited<ReturnType<typeof check>>;
    assert.equal(opened, 2);
    assert.equal(code, 1, stdout);
    assert.deepEqual(errorsOf(run), ['src/big.ts:1  error[no-foo]  holds foo']);
    assert.match(headOf(run), /, 2 findings in debt$/);
    assert.equal(notesOf(run).length, 1);
    assert.match(notesOf(run)[0]!, /src\/big\.ts/);
  });
});
