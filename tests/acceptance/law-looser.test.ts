import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, git, withSample, write } from './helpers.ts';
import { edit } from './law-change-bench.ts';

const LOOSER = /^note: the type .*$/m;

// A type under source takes the files of src/core away from library, which keeps no-console.
function split(s: string, more = ''): void {
  edit(s, '      command:\n', `      pure:\n        about: Pure helpers.\n        paths: ["src/core/**"]\n${more}      command:\n`);
  edit(s, 'paths: ["src/core/**"]\n        rules: [no-console]', 'paths: ["src/core/none/**"]\n        rules: [no-console]');
}

test('test 2620: files moved to a type that lacks a rule of the old one are told, and it blocks nothing', async () => {
  await withSample(async (s) => {
    split(s);
    const run = await check(s);
    assert.match(run.stdout, /^note: the type pure takes src\/core\/[^\n]*, which the law of the base gave to library: it lacks the rule no-console$/m);
    assert.equal(run.code, 0, run.stdout);
  });
});

test('test 2621: a wider list is told with what the files may use more, and a list that is not wider is not', async () => {
  const listed = (list: string) => (s: string) => {
    edit(s, '        rules: [no-console]\n', '        rules: [no-console]\n        may_use: [library]\n');
    git(s, 'commit', '-qam', 'list');
    git(s, 'branch', '-f', 'main');
    split(s, `        rules: [no-console]\n        may_use: ${list}\n`);
  };
  await withSample(async (s) => {
    listed('[library, pure, command]')(s);
    assert.match((await check(s)).stdout, /gave to library: it may also use command\n/);
  });
  await withSample(async (s) => {
    listed('[library, pure]')(s);
    const run = await check(s);
    assert.ok(!LOOSER.test(run.stdout), run.stdout);
  });
});

test('test 2622: a type no file of the base law had, and a move that loosens nothing, get no note', async () => {
  await withSample(async (s) => {
    edit(s, 'types:\n  source:', 'types:\n  docs:\n    about: Pages.\n    paths: ["notes/**"]\n  source:');
    write(s, 'notes/a.ts', 'export const a = 1;\n');
    git(s, 'add', '-A');
    assert.ok(!LOOSER.test((await check(s)).stdout));
  });
  await withSample(async (s) => {
    split(s, '        rules: [no-console]\n');
    assert.ok(!LOOSER.test((await check(s)).stdout));
  });
});

test('test 2623: a law of the base that cannot be read is said, and only when the change edits the law', async () => {
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.1.0\nbroken: true\n');
    git(s, 'commit', '-qam', 'broken');
    git(s, 'branch', '-f', 'main');
    edit(s, 'broken: true\n', '');
    assert.match((await check(s)).stdout, /^note: Lawcheck cannot read the law of the base, so it cannot say whether this change gives files a looser type$/m);
  });
});

test('test 2624: files that no type takes any more are told with the type they had and what no longer holds, unless required or ignored says it', async () => {
  const lose = (s: string) => edit(s, 'paths: ["src/**/*.ts", "!src/**/*.d.ts"]', 'paths: ["src/cli/**"]');
  await withSample(async (s) => {
    lose(s);
    const run = await check(s);
    assert.ok(run.stdout.includes('note: no type takes '), run.stdout);
    assert.match(run.stdout, /, which the law of the base gave to library: the rules [^\n]*no-console[^\n]* no longer hold there$/m);
    assert.equal(run.code, 0, run.stdout);
  });
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.1.0\nignored: ["src/core/**"]\n');
    assert.ok(!(await check(s)).stdout.includes('note: no type takes'));
  });
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.1.0\nrequired: ["src/core/**"]\n');
    lose(s);
    assert.ok((await check(s)).stdout.includes('note: no type takes'), 'an unchanged file is not reported by required in a plain check');
    assert.ok(!(await check(s, '--base', 'main', '--full')).stdout.includes('note: no type takes'));
  });
});
