import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import type { Doors } from '../../dist/app/run.js';
import { linesAdded } from '../../dist/core/judgement/new-lines.js';
import { settleChange, toAsk, whoFound } from '../../dist/core/judgement/settle.js';
import type { OldFound } from '../../dist/core/judgement/settle.js';
import type { Finding, Report } from '../../dist/core/report/shapes.js';
import { settledLines } from '../../dist/output/check-notes.js';
import { PORTION } from '../../dist/steps/running/portion/texts.js';
import { GIT_ENV, write } from '../acceptance/helpers.ts';
import { FOO, onBranch, put } from '../acceptance/old-findings-shared.ts';
import { COMMIT, pure } from '../properties/support.ts';
import { inside } from './run-inside.ts';

const CHECK = ['check', '--base', 'main'];

// The git of a run, which keeps the name of each question about an old text and how many files it asked for.
function counting(asked: [string, number][]): (doors: Doors) => Partial<Doors> {
  return ({ git }) => ({
    git: {
      ...git,
      treeAt: (root, commit, paths) => (asked.push(['treeAt', paths.length]), git.treeAt(root, commit, paths)),
      blobAt: (root, commit, path) => (asked.push(['blobAt', 1]), git.blobAt(root, commit, path)),
      blobsAt: (root, commit, paths) => (asked.push(['blobsAt', paths.length]), git.blobsAt(root, commit, paths)),
      blobsById: (root, ids) => (asked.push(['blobsById', ids.length]), git.blobsById(root, ids)),
      sizesOf: (root, ids) => (asked.push(['sizesOf', ids.length]), git.sizesOf(root, ids)),
      convertedPaths: (root, commit, paths) => (asked.push(['convertedPaths', paths.length]), git.convertedPaths(root, commit, paths)),
    },
  });
}

test('test 2069: a change in which no rule finds anything asks git for no old text and starts one runner, and one finding asks for the files of the change once', async () => {
  await onBranch({ ...FOO, 'src/a.ts': 'foo\n', 'src/b.ts': 'b\n', 'src/c.ts': 'c\n' }, async (repo) => {
    const none: [string, number][] = [];
    const some: [string, number][] = [];
    put(repo, { 'src/b.ts': 'b\nend\n', 'src/c.ts': 'c\nend\n' });
    let opened = 0;
    const clean = await inside(repo, CHECK, GIT_ENV, (doors) => ({ ...counting(none)(doors), rules: { ...doors.rules, open: (limit) => (opened++, doors.rules.open(limit)) } }));
    assert.equal(clean.stdout, 'lawcheck: PASS  2 changed files (against main)\n');
    assert.deepEqual([none.filter(([, files]) => files > 0), opened], [[], 1]);
    write(repo, 'src/a.ts', 'foo\nend\n');
    const found = await inside(repo, CHECK, GIT_ENV, counting(some));
    assert.equal(found.stdout, 'lawcheck: PASS  3 changed files (against main), 1 finding in debt\n');
    assert.deepEqual(some.filter(([, files]) => files > 0), [['sizesOf', 3], ['convertedPaths', 3], ['blobsById', 3]]);
  });
});

test('test 2102: a reader that fails on the old text alone ends no run, and a note says why the use counts as new', async () => {
  const law = 'lawcheck: 0.1.0\ntypes:\n  api:\n    paths: ["src/api/**"]\n    may_use: [api]\n  db:\n    paths: ["src/db/**"]\n';
  await onBranch({ '.lawcheck/law.yaml': law, 'src/api/a.ts': "import '../db/b.js';\n", 'src/db/b.ts': 'x\n' }, async (repo) => {
    write(repo, 'src/api/a.ts', "import '../db/b.js';\nend();\n");
    let opened = 0;
    const run = await inside(repo, CHECK, GIT_ENV, ({ readers }) => ({
      readers: {
        ...readers,
        open: (files) => {
          const reader = readers.open(files);
          const error = { code: 'reader-failed', message: 'the reader failed', why: 'w' } as const;
          return ++opened === 1 ? reader : { ...reader, uses: async () => ({ error }) };
        },
      },
    }));
    assert.match(run.stdout, /^src\/api\/a\.ts:1 {2}error\[forbidden-use\]/m);
    assert.match(run.stdout, /^note: the reader for forbidden-use could not read the old text of src\/api\/a\.ts, so its findings there count as new$/m);
    assert.equal(run.code, 1);
  });
});

test('test 2071: the answer does not depend on how the old texts are cut into portions', async () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  await onBranch({ ...FOO, ...Object.fromEntries(names.map((name) => [`src/${name}.ts`, `foo ${name}\n`])) }, async (repo) => {
    put(repo, Object.fromEntries(names.map((name) => [`src/${name}.ts`, `foo ${name}\nend\n${name === 'c' ? 'foo\n' : ''}`])));
    const whole = await inside(repo, [...CHECK, '--json'], GIT_ENV);
    const shipped = PORTION.bytes;
    PORTION.bytes = 1;
    try {
      assert.equal((await inside(repo, [...CHECK, '--json'], GIT_ENV)).stdout, whole.stdout);
    } finally {
      PORTION.bytes = shipped;
    }
    assert.deepEqual([JSON.parse(whole.stdout).summary.errors, JSON.parse(whole.stdout).summary.debt], [1, 5]);
  });
});

test('test 2073: the lines a text did not have are named by their numbers', () => {
  const added = (now: string, before: string) => [...linesAdded(now.split(' '), before.split(' '))];
  assert.deepEqual(added('a x b', 'a b'), [2]);
  assert.deepEqual(added('a a a', 'a a'), [3]);
  assert.deepEqual(added('b a', 'a b'), []);
  assert.deepEqual(added('x f y f z', 'f z'), [1, 2, 3]);
  assert.deepEqual(added('a b', 'a b'), []);
});

test('test 2073: as many lines are added as the new text holds more of each', () => {
  const text = fc.array(fc.constantFrom('a', 'b', 'c'), { maxLength: 8 });
  pure(COMMIT, fc.tuple(text, text), { classes: {} }, ([now, before]) => {
    const added = linesAdded(now, before);
    for (const line of ['a', 'b', 'c']) {
      const count = (of: string[]) => of.filter((one) => one === line).length;
      const named = [...added].filter((at) => now[at - 1] === line).length;
      assert.equal(named, Math.max(0, count(now) - count(before)));
    }
  });
});

const finding = (more: Partial<Finding> = {}): Finding => ({ code: 'r', rule: 'r', severity: 'error', debt: false, file: 'a.ts', line: 1, type: 't', message: 'm', why: 'w', ...more });
const report = (...findings: Finding[]): Report => ({ mode: 'change', base: 'main', changed: 1, findings, debt: [], waivers: [] });
const NOTHING: OldFound = { findings: [], newLines: new Map(), uncompared: [] };
const scripts = new Set(['r', 's']);

function settled(old: Partial<OldFound>, ...findings: Finding[]) {
  const all = report(...findings);
  const { uncompared, numbers } = settleChange(all, { ...NOTHING, ...old }, { asked: whoFound(all, scripts), strict: false });
  return { blocking: all.findings.length, debt: all.debt.map(({ severity }) => severity), uncompared, numbers };
}

test('test 2075: what is not known to be old stays new, for a rule in one file, for a file, and for a rule that reads', () => {
  const old = [finding()];
  assert.deepEqual(settled({ findings: old }, finding()), { blocking: 0, debt: ['warning'], uncompared: [], numbers: [] });
  const cases: [Partial<OldFound>, string][] = [
    [{ uncompared: [{ rule: 'r', file: 'a.ts', why: 'crashed' }] }, 'crashed'],
    [{ uncompared: [{ rule: null, file: 'a.ts', why: 'large' }] }, 'large'],
    [{ uncompared: [{ rule: 'r', file: 'a.ts', why: 'reads' }] }, 'reads'],
  ];
  for (const [state, why] of cases) {
    const { blocking, debt, uncompared } = settled({ findings: old, ...state }, finding());
    assert.deepEqual([blocking, debt, uncompared.map((one) => one.why)], [1, [], [why]]);
  }
  assert.deepEqual(settled({ findings: old, uncompared: [{ rule: 's', file: 'a.ts', why: 'crashed' }] }, finding()).uncompared, []);
  assert.deepEqual(settled({ uncompared: [{ rule: 'r', file: 'a.ts', why: 'reads' }] }, finding({ severity: 'warning' })).uncompared, []);
});

test('test 2075: a review, and a file whose uses are not read, are never asked for or compared', () => {
  const others = [finding({ code: 'q', rule: 'q' }), finding({ code: 'not-reviewed', rule: 'q' }), finding({ code: 'uses-not-read', rule: null })];
  const all = report(...others);
  assert.equal(toAsk(all, whoFound(all, scripts)).size, 0);
  assert.equal(settled({ findings: others }, ...others).blocking, 3);
});

test('test 2076: a note names three files and counts the rest, with one line for each rule and reason', () => {
  const crashed = ['d', 'c', 'b', 'a', 'a'].map((name) => ({ rule: 'r', file: `${name}.ts`, why: 'crashed' as const }));
  const node = { when: 'load' as const, what: 'node:fs', by: 'the package a' };
  const reads = [{ rule: 's', file: 'a.ts', why: 'reads' as const, reads: { ...node, by: null } }, { rule: 'r', file: 'b.ts', why: 'reads' as const, reads: node }];
  const files = 'so its findings in the changed files are not compared with the base and count as new';
  assert.deepEqual(settledLines({ uncompared: [...crashed, ...reads], numbers: [] }, (text) => text), [
    `note: r reads files itself (the package a uses node:fs), ${files}`,
    `note: s reads files itself (through node:fs), ${files}`,
    'note: r crashed on the old text of a.ts, b.ts, c.ts and 1 more file, so its findings there count as new',
  ]);
});

test('test 2103: a rule is named for its number once, only where the old message is gone and differs in digits alone, and the finding stays new', () => {
  const says = (message: string, line = 1) => finding({ message, line });
  const old = { findings: [says('holds 85 lines'), says('holds 1,200 lines')] };
  assert.deepEqual(settled(old, says('holds 80 lines'), says('holds 1.5 lines', 2)), { blocking: 2, debt: [], uncompared: [], numbers: ['r'] });
  // Nothing went away, so the new one is one more breach and no number that changed.
  assert.deepEqual(settled(old, says('holds 85 lines'), says('holds 1,200 lines'), says('holds 80 lines', 2)).numbers, []);
  assert.deepEqual(settled(old, says('has 80 lines')).numbers, []);
  assert.deepEqual(settled(old, finding({ message: 'holds 80 lines', file: 'b.ts' })).numbers, []);
  assert.deepEqual(settled({ findings: [finding({ said: 'holds {amount} of 5', amount: 9 })] }, finding({ said: 'holds {amount} of 6', amount: 8 })).numbers, []);
  const six = ['a', 'b', 'c', 'd', 'e', 'f'];
  assert.equal(settledLines({ uncompared: [], numbers: six }, (text) => text).length, 6);
});
