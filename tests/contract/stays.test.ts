import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../harness/tool.ts';
import { LOWER_STAYS_VARIABLE } from '../harness/stays.ts';
import { inTemp } from './harness-bench.ts';

const harness = (name: string) => pathToFileURL(join(ROOT, 'tests', 'harness', name)).href;

function run(dir: string, body: string, env: NodeJS.ProcessEnv = {}): { code: number | null; out: string } {
  const file = join(dir, 'made.test.mjs');
  writeFileSync(file, `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\n${body}\n`);
  const { NODE_TEST_CONTEXT: _, ...inherited } = process.env;
  const args = ['--test', `--import=${harness('tool.ts')}`, `--test-reporter=${harness('reporter.ts')}`, file];
  const result = spawnSync(process.execPath, args, { cwd: dir, env: { ...inherited, LAWCHECK_TIE: '', ...env }, encoding: 'utf8' });
  return { code: result.status, out: result.stdout };
}

test('test 2292: a test file whose process stays after its last test is red, with its name and what holds it', async () => {
  await inTemp(async (dir) => {
    const { code, out } = run(dir, "test('passes', () => { assert.ok(true); setInterval(() => {}, 1000); });", { [LOWER_STAYS_VARIABLE]: '500' });
    assert.equal(code, 1);
    assert.match(out, /RED .*made\.test\.mjs/);
    assert.match(out, /stays {4}its process had not ended 500 ms after its last test, held by .*Timeout/);
  });
});

test('test 2293: a test file that ends in time is untouched, also when something holds its process for a while after its last test', async () => {
  await inTemp(async (dir) => {
    const { code, out } = run(dir, "test('passes', () => { assert.ok(true); setTimeout(() => {}, 200); });");
    assert.equal(code, 0, out);
    assert.doesNotMatch(out, /stays {4}|RED /);
  });
});
