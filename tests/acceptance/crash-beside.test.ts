import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, findingLines, write } from './helpers.ts';
import { withRules } from './rule-bench.ts';

const THROWS = "export function check() { throw new Error('boom'); }\n";
const FINDS = "export function check() { return [{ line: 1, message: 'found' }]; }\n";
const CRASHED = '.lawcheck/rules/no-console.mjs  error[rule-crashed]  throws on src/core/new.ts: boom';

async function withCrash(body: (s: string) => Promise<void>): Promise<void> {
  await withRules({ 'no-console': THROWS, 'no-todo': FINDS }, async (s) => {
    write(s, 'src/core/new.ts', '// end\n');
    await body(s);
  });
}

test('test 2528: a script rule that crashes hides no finding of the other rules, and the run still ends with exit 2', async () => {
  await withCrash(async (s) => {
    const run = await check(s);
    assert.equal(run.code, 2, run.stdout);
    assert.equal(run.stdout.split('\n')[0], 'lawcheck: ERROR  1 error');
    assert.deepEqual(findingLines(run.stdout), [CRASHED, 'src/core/new.ts:1  warning[no-todo]  found'], run.stdout);
    assert.match(run.stdout, /^the other rules: 1 warning in 1 changed file \(against main\)$/m);
    assert.equal(run.stdout.trimEnd().split('\n').at(-1), 'next: fix .lawcheck/rules/no-console.mjs, then run lawcheck check');
  });
});

test('test 2529: with --json the findings of the other rules stand in other_findings, and findings stays empty', async () => {
  await withCrash(async (s) => {
    const run = await check(s, '--base', 'main', '--json');
    assert.equal(run.code, 2, run.stdout);
    const document = JSON.parse(run.stdout);
    assert.deepEqual([document.schema, document.result, document.findings], ['lawcheck-error/1', 'error', []]);
    assert.deepEqual(document.other_findings.map((f: { code: string; file: string }) => [f.code, f.file]), [['no-todo', 'src/core/new.ts']]);
    assert.deepEqual(document.errors.map((e: { code: string }) => e.code), ['rule-crashed']);
  });
});

test('test 2530: --tap marks the line of the crashed rule, gives the others their results and bails out', async () => {
  await withCrash(async (s) => {
    const run = await check(s, '--base', 'main', '--tap');
    assert.equal(run.code, 2, run.stdout);
    assert.match(run.stdout, /^not ok \d+ - no-console\n {2}---\n {2}message: "throws on src\/core\/new\.ts: boom"$/m);
    assert.match(run.stdout, /^not ok \d+ - no-todo # TODO advisory, \d+ findings$/m);
    assert.match(run.stdout, /^Bail out! rule-crashed: throws on src\/core\/new\.ts: boom$/m);
  });
});

test('test 2531: a waiver of a crashed rule is not called unused, and the findings of the crashed rule from earlier portions are not printed', async () => {
  await withRules({ 'no-console': "export function check({ files: [f] }) { if (f.path.endsWith('b.ts')) throw new Error('boom'); return [{ line: 1, message: 'own' }]; }\n", 'no-todo': FINDS }, async (s) => {
    write(s, 'src/core/a.ts', '// lawcheck-waive no-console -- kept\n// end\n');
    write(s, 'src/core/b.ts', `// ${'x'.repeat(2 * 1024 * 1024)}\n`);
    const run = await check(s);
    assert.equal(run.code, 2, run.stdout);
    assert.ok(!run.stdout.includes('own'), run.stdout);
    assert.ok(!run.stdout.includes('waiver-unused'), run.stdout);
    assert.ok(run.stdout.includes('src/core/b.ts:1  warning[no-todo]'), run.stdout);
  });
});
