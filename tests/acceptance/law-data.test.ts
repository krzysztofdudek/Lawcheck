import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionsRead } from './law-data-shared.ts';
import { append, check, git, lawcheck, withSample, write } from './helpers.ts';
import { edit } from './law-change-bench.ts';

const WARNING = /warning\[uses-not-read\] {2}(.*)$/m;

function addFiles(s: string): void {
  edit(s, 'types:\n  source:', 'types:\n  schema:\n    about: Schemas.\n    paths: ["schema/**"]\n    may_use: []\n  source:');
  write(s, 'schema/shop.avsc', '{}\n');
  write(s, 'schema/shop.prisma', 'model A { id Int @id }\n');
  git(s, 'add', '-A');
}

test('test 2600: an ending the law names under data is a data file, beside the built-in ones, and .prisma is built in', async () => {
  await withSample(async (s) => {
    addFiles(s);
    assert.equal(WARNING.exec((await check(s)).stdout)?.[1], '1 file of type schema is not read for uses: 1 .avsc');
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.3.0\ndata: [".AVSC"]\n');
    const run = await check(s);
    assert.ok(!WARNING.test(run.stdout), run.stdout);
    assert.equal(run.code, 0, run.stdout);
    const doctor = await lawcheck(s, ['doctor']);
    assert.ok(!doctor.stdout.includes('.avsc') && !doctor.stdout.includes('.prisma'), doctor.stdout);
  });
});

test('test 2601: an ending of a language Lawcheck reads, and a value that is no ending, are errors of the law at their line', async () => {
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.3.0\ndata:\n  - .avsc\n  - .TS\n  - avsc\n  - .d.ts\n');
    const run = await check(s);
    assert.equal(run.code, 2);
    assert.deepEqual(run.stdout.split('\n').filter((line) => line.startsWith('.lawcheck')), [
      ".lawcheck/law.yaml:4  error[law-invalid]  'data' names '.TS', an ending of a language Lawcheck reads",
      ".lawcheck/law.yaml:5  error[law-invalid]  'data' takes endings such as '.avsc', and 'avsc' is none",
      ".lawcheck/law.yaml:6  error[law-invalid]  'data' takes endings such as '.avsc', and '.d.ts' is none",
    ]);
  });
});

test('test 2602: a change of data is told among the changes of the law', async () => {
  await withSample(async (s) => {
    append(s, '.lawcheck/law.yaml', 'data: [".avsc"]\n');
    assert.match((await check(s)).stdout, /this change edits the law that judges it: adds \.avsc to data\n/);
  });
});

test('test 2603: the endings data may not name are those of the languages the readers read', async () => {
  const { listed, read } = await extensionsRead();
  assert.deepEqual(listed, read);
});
