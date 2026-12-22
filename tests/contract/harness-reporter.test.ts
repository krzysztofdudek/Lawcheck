import { test } from 'node:test';
import assert from 'node:assert/strict';
import plainAssert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { skipReason } from '../harness/skips.ts';
import { withoutTypeStrippingWarning, PLATFORM_SKIPS, ROOT, testFolder } from '../harness/tool.ts';
import { promiseOf } from '../harness/promises.ts';
import { judgeRun, killsSince, oomKills } from '../harness/reporter.ts';
import { ENV, WINDOWS, inTemp } from './harness-bench.ts';

async function* stream(...list: { type: string; data: object }[]): AsyncGenerator<{ type: string; data: object }> {
  for (const event of list) yield event;
}

const failedFile = (error: object) => stream({ type: 'test:fail', data: { name: 'test 5: a test', file: join(ROOT, 'tests', 'unit', 'x.test.ts'), nesting: 0, details: { duration_ms: 1, error } } });

const ended = { code: 'ERR_TEST_FAILURE', message: 'test failed' };

test('test 1004: the reporter says how the process of a test file ended, and counts the processes the kernel killed for lack of memory only after a SIGKILL', async (t) => {
  const tie = process.env.LAWCHECK_TIE;
  delete process.env.LAWCHECK_TIE;
  t.after(() => {
    if (tie !== undefined) process.env.LAWCHECK_TIE = tie;
  });
  const got = async (error: object, kills: number | null): Promise<string> => {
    const text = (await judgeRun(failedFile(error), { system: 'linux', started: null, target: 0, oomKills: () => kills })).text;
    return /^got {6}(.*)$/m.exec(text)![1]!;
  };
  const killed = { ...ended, signal: 'SIGKILL' };
  assert.equal(await got(killed, 2), 'test failed: SIGKILL ended the process of the test file, and memory.events of this cgroup counts 2 processes the kernel killed for lack of memory');
  assert.equal(await got(killed, 1), 'test failed: SIGKILL ended the process of the test file, and memory.events of this cgroup counts 1 process the kernel killed for lack of memory');
  assert.equal(await got(killed, 0), 'test failed: SIGKILL ended the process of the test file');
  assert.equal(await got(killed, null), 'test failed: SIGKILL ended the process of the test file');
  assert.equal(await got({ ...ended, signal: 'SIGTERM' }, 2), 'test failed: SIGTERM ended the process of the test file');
  assert.equal(await got({ ...ended, failureType: 'testCodeFailure', exitCode: 3 }, 2), 'test failed: the process of the test file exited with 3');
  assert.equal(await got({ ...ended, failureType: 'testCodeFailure', exitCode: 0 }, 2), 'test failed');
  assert.equal(await got({ code: 'ERR_ASSERTION', message: 'a is not b', signal: 'SIGKILL' }, 2), 'a is not b');
  let read = 0;
  const passing = stream({ type: 'test:pass', data: { name: 'test 5: a test', file: join(ROOT, 'tests', 'unit', 'x.test.ts'), nesting: 0, details: { duration_ms: 1 } } });
  assert.equal((await judgeRun(passing, { system: 'linux', started: null, target: 0, oomKills: () => ++read })).red, false);
  assert.equal(read, 0);
});

test('test 1004: the count of killed processes is read from memory.events of the cgroup the process names, and a run reports only the kills since it started', async () => {
  await inTemp(async (dir) => {
    const proc = join(dir, 'cgroup');
    mkdirSync(join(dir, 'sys', 'job'), { recursive: true });
    const events = join(dir, 'sys', 'job', 'memory.events');
    writeFileSync(proc, '0::/job\n');
    writeFileSync(events, 'low 0\nhigh 0\nmax 4\noom 3\noom_kill 3\n');
    assert.equal(oomKills(proc, join(dir, 'sys')), 3);
    writeFileSync(events, 'low 0\nmax 4\n');
    assert.equal(oomKills(proc, join(dir, 'sys')), null);
    writeFileSync(proc, '12:memory:/job\n');
    assert.equal(oomKills(proc, join(dir, 'sys')), null);
    assert.equal(oomKills(join(dir, 'missing'), join(dir, 'sys')), null);
  });
  const totals = [5, 8];
  const since = killsSince(() => totals.shift() ?? null);
  assert.equal(since(), 3);
  assert.equal(killsSince(() => null)(), null);
  const later = [4, null];
  assert.equal(killsSince(() => (later.length > 0 ? later.shift()! : null))(), null);
  const reset = [9, 2];
  assert.equal(killsSince(() => reset.shift() ?? null)(), 0);
});

test('test 1800: the reporter counts no test for a test file that node reports as a whole under its path with backslashes, as on Windows', async () => {
  const file = join(ROOT, 'tests', 'unit', 'x.test.ts');
  const passed = (name: string) => ({ type: 'test:pass', data: { name, file, nesting: 0, details: { duration_ms: 1 } } });
  const { text } = await judgeRun(stream(passed('test 5: a test'), passed('tests\\unit\\x.test.ts')), { system: 'win32', started: null, target: 0 });
  assert.match(text, /ran 1 test files, 1 tests: 1 passed/);
});

function nodeTest(dir: string, name: string, body: string): { code: number | null; out: string } {
  const file = join(dir, 'scratch.test.ts');
  const harness = pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href;
  writeFileSync(file, [`import { test } from 'node:test';`, `import assert from 'node:assert/strict';`, `import { startTool } from ${JSON.stringify(harness)};`, `test(${JSON.stringify(name)}, async () => {`, body, '});', ''].join('\n'));
  const reporter = pathToFileURL(join(ROOT, 'tests', 'harness', 'reporter.ts')).href;
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_STARTED: '', LAWCHECK_TIE: '' };
  // node:test marks its own child processes with NODE_TEST_CONTEXT, and a test file run under that mark does not run tests of its own.
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', `--test-reporter=${reporter}`, '--test-reporter-destination=stdout', file], { cwd: dir, env, encoding: 'utf8' });
  return { code: result.status, out: result.stdout + withoutTypeStrippingWarning(result.stderr) };
}

test('R-90: harness-count, an assertion the harness counts keeps its meaning: match passes on a match and fails on none, through node:assert and node:assert/strict', () => {
  const text = ['a', 'b', 'c'].join('');
  for (const match of [assert.match, plainAssert.match, plainAssert.strict.match]) {
    match(text, /b/);
    assert.throws(() => match(text, /z/), /did not match/);
  }
  assert.doesNotMatch(text, /z/);
  assert.throws(() => assert.doesNotMatch(text, /b/), /expected to not match/);
});

test('R-49: a test of a file that asserts nothing fails the run, whether it is empty or only waits for the timer of the test before it', () => {
  const folder = testFolder('lawcheck-count-');
  try {
    const file = join(folder.dir, 'scratch.test.ts');
    writeFileSync(
      file,
      [
        `import { test } from 'node:test';`,
        `import assert from 'node:assert/strict';`,
        `test('test 1: asserts', () => { assert.equal(2 + 2, 4); });`,
        `test('test 1: asserts nothing', async () => { await new Promise((done) => setTimeout(done, 50)); });`,
      ].join('\n'),
    );
    const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_TIE: '', LAWCHECK_STARTED: '' };
    delete env.NODE_TEST_CONTEXT;
    const harness = pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href;
    const run = spawnSync(process.execPath, ['--test', `--import=${harness}`, file], { cwd: folder.dir, env, encoding: 'utf8' });
    assert.notEqual(run.status, 0);
    assert.match(run.stdout + run.stderr, /harness-count: the test made no assertion/);
  } finally {
    folder.remove();
  }
});

test('harness-count: a test that starts the tool and reads none of its outputs fails', async () => {
  await inTemp(async (dir) => {
    writeFileSync(join(dir, 'quiet.mjs'), '');
    const env = JSON.stringify(ENV);
    const own = `(await import(${JSON.stringify(pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href)})).testFolder('nested-', ${JSON.stringify(dir)}).dir`;
    const silent = nodeTest(dir, 'test 1: a test that compares nothing', `await startTool(${own}, ['check'], ${env}, { cli: ${JSON.stringify(join(dir, 'quiet.mjs'))} }).ended;`);
    assert.equal(silent.code, 1, silent.out);
    assert.match(silent.out, /harness-count: the test started the tool 1 times and read none of its outputs/);
    const compared = nodeTest(dir, 'test 1: a test that compares', `assert.equal((await startTool(${own}, ['check'], ${env}, { cli: ${JSON.stringify(join(dir, 'quiet.mjs'))} }).ended).code, 0);`);
    assert.equal(compared.code, 0, compared.out);
  });
});

test('question 95: the reporter: one block per red test, last, with its promise, what was got and the rerun command', async () => {
  await inTemp(async (dir) => {
    const red = nodeTest(dir, 'test 3: the failing run', "assert.equal('lawcheck: PASS', 'lawcheck: FAIL', 'the first line');");
    assert.equal(red.code, 1);
    const lines = red.out.trimEnd().split('\n');
    const at = lines.findIndex((line) => line.startsWith('RED '));
    assert.ok(at > 0, red.out);
    assert.match(lines[0]!, /^ran 1 test files, 1 tests: 0 passed, 1 failed$/);
    assert.match(lines[at]!, /^RED {6}test 3  \S*scratch\.test\.ts$/);
    assert.equal(lines[at + 1], 'promise  test 3: what this test expects');
    assert.match(lines[at + 2]!, /^got      the first line$/);
    assert.ok(lines.includes("rerun    npm run t -- 'test 3'"), red.out);
    assert.equal(lines[lines.length - 1], 'if the promise changed, the change says so in tests/weakenings.md, and the suite guard checks the row (tests/README.md)');
    const green = nodeTest(dir, 'test 3: the failing run', 'assert.equal(1, 1);');
    assert.equal(green.code, 0);
    assert.ok(!green.out.includes('RED'), green.out);
    const missing = nodeTest(dir, 'test 3: the failing run', `throw new (await import(${JSON.stringify(pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href)})).CouldNotRun('docker is not on the PATH');`);
    assert.equal(missing.code, 1);
    assert.match(missing.out, /\ncould not run  docker is not on the PATH\n/);
  });
});

test('question 95: a skip comes only from PLATFORM_SKIPS, keyed by file and whole test name, with a platform and a reason', () => {
  assert.throws(() => skipReason('tests/unit/a.test.ts', 'test 1: a test', 'a part no entry names'), /without an entry in PLATFORM_SKIPS/);
  for (const entry of PLATFORM_SKIPS) {
    assert.ok(['win32', 'darwin', 'linux', 'root'].includes(entry.platform), JSON.stringify(entry));
    assert.ok(entry.reason.length > 0 && entry.part.length > 0 && entry.file.length > 0 && entry.test.length > 0, JSON.stringify(entry));
  }
  const listed = PLATFORM_SKIPS.find((entry) => entry.platform === 'win32' && entry.file !== 'tests/harness')!;
  assert.equal(skipReason(listed.file, listed.test, listed.part), WINDOWS ? listed.reason : null);
  assert.throws(() => skipReason(listed.file, `${listed.test.split(':')[0]}: another test of the same id`, listed.part), /without an entry/);
});

test('question 95: harness-N, each harness invariant has its promise text for the reporter', () => {
  for (const id of ['harness-1', 'harness-2', 'harness-3', 'harness-4', 'harness-5', 'harness-6', 'harness-7', 'harness-8', 'harness-count']) {
    const promised = promiseOf(id);
    assert.ok(promised !== null && promised.text.length > 20, id);
  }
});

test('test 1711: a test that changes the checkout fails the run after the tests of its file, and the report names that file in its head and its rerun line', async () => {
  await inTemp(async (dir) => {
    // A checkout of its own, with the harness alone, so the change is in no file another test compares.
    cpSync(join(ROOT, 'tests', 'harness'), join(dir, 'tests', 'harness'), { recursive: true });
    cpSync(join(ROOT, 'tests', 'numbers.ts'), join(dir, 'tests', 'numbers.ts'));
    cpSync(join(ROOT, 'tests', 'guard'), join(dir, 'tests', 'guard'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), WINDOWS ? 'junction' : 'dir');
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n');
    writeFileSync(join(dir, 'tests', 'a.test.ts'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { writeFileSync } from 'node:fs';\ntest('test 7: a', () => assert.equal(writeFileSync(new URL('../left.txt', import.meta.url), 'x'), undefined));\n");
    const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_TIE: '' };
    delete env.NODE_TEST_CONTEXT;
    const reporter = pathToFileURL(join(ROOT, 'tests', 'harness', 'reporter.ts')).href;
    const harness = pathToFileURL(join(dir, 'tests', 'harness', 'tool.ts')).href;
    const run = spawnSync(process.execPath, ['--test', `--import=${harness}`, `--test-reporter=${reporter}`, '--test-reporter-destination=stdout', join('tests', 'a.test.ts')], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /^RED {6}tests\/a\.test\.ts/m);
    assert.match(run.stdout, /harness-8: the tests of tests\/a\.test\.ts changed the Lawcheck checkout: left\.txt/);
    assert.match(run.stdout, /^rerun {4}npm run t -- tests\/a\.test\.ts$/m);
  });
});
