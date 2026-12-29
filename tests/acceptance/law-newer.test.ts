import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, git, lawcheck, ROOT, withSample } from './helpers.ts';
import { edit } from './law-change-bench.ts';

const RUNNING = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;

const NEWER = [
  `.lawcheck/law.yaml:2  error[law-invalid]  this Lawcheck, ${RUNNING}, does not know 'layers'; the law is written for 9.0.0`,
  '  why:  an older Lawcheck cannot judge by a newer law',
  '',
  'next: update Lawcheck to 9.0.0 or later, then run lawcheck check',
  '',
].join('\n');

test('test 2610: an unknown key in a law written for a newer Lawcheck says so in check, explain and doctor', async () => {
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 9.0.0\nlayers: 1\n');
    for (const args of [['check'], ['explain', 'src/core/price.ts']]) {
      const run = await lawcheck(s, args);
      assert.equal(run.code, 2);
      const expected = args[0] === 'check' ? NEWER : NEWER.replace('run lawcheck check', `run lawcheck ${args[0]} again`);
      assert.equal(run.stdout.slice(run.stdout.indexOf('.lawcheck')), expected, run.stdout);
    }
    const doctor = await lawcheck(s, ['doctor']);
    assert.ok(doctor.stdout.includes("does not know 'layers'; the law is written for 9.0.0"), doctor.stdout);
    const json = JSON.parse((await lawcheck(s, ['check', '--json'])).stdout);
    assert.equal(json.errors[0].why, 'an older Lawcheck cannot judge by a newer law');
  });
});

test('test 2611: an unknown value of a newer law is named too, an older or equal number keeps the plain message, and a newer law read whole judges as ever', async () => {
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 9.0.0\n');
    edit(s, 'status: advisory\n', 'status: quiet\n');
    assert.match((await check(s)).stdout, /does not know 'quiet'; the law is written for 9\.0\.0\n/);
  });
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', `lawcheck: ${RUNNING}\nlayers: 1\n`);
    assert.match((await check(s)).stdout, /law\.yaml:2 {2}error\[law-invalid\] {2}unknown key 'layers' at the top of the law\n/);
  });
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 9.0.0\n');
    const run = await check(s);
    assert.equal(run.code, 0, run.stdout);
  });
});

test('test 2612: the law of the base, written for a newer Lawcheck, says so under --law-from', async () => {
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 9.0.0\nlayers: 1\n');
    git(s, 'commit', '-qam', 'newer');
    const run = await check(s, '--base', 'main', '--law-from', 'HEAD');
    assert.ok(run.stdout.includes("does not know 'layers'; the law is written for 9.0.0, in the law of 'HEAD' that --law-from names\n"), run.stdout);
  });
});

test('test 2613: a law that uses something newer than its number is told to raise it, and one that says the newer number is not', async () => {
  await withSample(async (s) => {
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.1.0\ndata: [".avsc"]\n');
    edit(s, '    status: advisory\n', '    status: advisory\n    scope: files\n');
    const run = await check(s);
    assert.ok(
      run.stdout.includes("note: the law uses the key 'data', new in 0.3.0, and the key 'scope', new in 0.2.0, and says 0.1.0; raise the number after lawcheck: in .lawcheck/law.yaml to 0.3.0, so that an older Lawcheck says to update\n"),
      run.stdout,
    );
    edit(s, 'lawcheck: 0.1.0\n', 'lawcheck: 0.3.0\n');
    assert.ok(!(await check(s)).stdout.includes('raise the number'));
  });
});

test('test 2614: a brace that holds ** is told as new in 0.2.0', async () => {
  await withSample(async (s) => {
    edit(s, 'paths: ["tools/**/*.{mjs,js}"]', 'paths: ["tools/{**,none}/*.{mjs,js}"]');
    assert.match((await check(s)).stdout, /^note: the law uses a '\/' or a '\*\*' inside a brace of a pattern, new in 0\.2\.0, and says 0\.1\.0;/m);
  });
});
