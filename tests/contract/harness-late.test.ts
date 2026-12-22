import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync as existsSyncOf } from 'node:fs';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';
import { LOWER_BUDGET_VARIABLE, ROOT } from '../harness/tool.ts';
import { judgeRun } from '../harness/reporter.ts';
import { ALONE, runRound } from '../harness/alone.ts';
import { failedTests } from '../harness/merge.ts';
import { inTemp } from './harness-bench.ts';

// Made-up test files and a round of the runner over them, as tests/run.ts runs one, with the budget of every test of the round lowered to BUDGET. Each timed test writes a line to its own log every time it runs.
const BUDGET = 1_000;

const OVER = 1_500;

function timed(dir: string, i: number, name: string, { slow, body = [] }: { slow: 'first' | 'always' | 'never'; body?: string[] }): string[] {
  return [
    `test(${JSON.stringify(name)}, () => {`,
    `  const log = join(${JSON.stringify(dir)}, 'runs-${i}.log');`,
    "  appendFileSync(log, 'run\\n');",
    "  const runs = readFileSync(log, 'utf8').split('\\n').filter(Boolean).length;",
    `  if (${slow === 'always' ? 'true' : slow === 'first' ? 'runs === 1' : 'false'}) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${OVER});`,
    ...body.map((line) => `  ${line}`),
    '  assert.ok(runs > 0);',
    '});',
  ];
}

function madeUp(dir: string, name: string, parts: string[][]): string {
  const lines = ["import { after, describe, test } from 'node:test';", "import assert from 'node:assert/strict';", "import { appendFileSync, readFileSync } from 'node:fs';", "import { join } from 'node:path';", ...parts.flat()];
  const file = join(dir, `${name}.test.mjs`);
  writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

const runsOf = (dir: string, i: number): number => (existsSyncOf(join(dir, `runs-${i}.log`)) ? readFileSync(join(dir, `runs-${i}.log`), 'utf8').split('\n').filter(Boolean).length : 0);

function round(dir: string, files: string[]): { red: boolean; out: string; events: string } {
  const harness = pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href;
  const reporter = pathToFileURL(join(ROOT, 'tests', 'harness', 'reporter.ts')).href;
  const recorder = pathToFileURL(join(ROOT, 'tests', 'harness', 'record.ts')).href;
  const env: NodeJS.ProcessEnv = { ...process.env, [LOWER_BUDGET_VARIABLE]: String(BUDGET), LAWCHECK_TIE: '', LAWCHECK_TARGET_MS: '', LAWCHECK_STARTED: '' };
  delete env.NODE_TEST_CONTEXT;
  const events = join(dir, 'events.jsonl');
  rmSync(events, { force: true });
  const shown = join(dir, 'out.txt');
  const base = ['--test', `--import=${harness}`, '--test-timeout=60000'];
  const fd = openSync(shown, 'w');
  let written = '';
  let red: boolean;
  try {
    red = runRound({ first: (verdict) => [...base, `--test-reporter=${reporter}?verdict=${encodeURIComponent(verdict)}`, `--test-reporter-destination=stdout`, `--test-reporter=${recorder}`, `--test-reporter-destination=${events}`, ...files], base, env, events, write: (text) => (written += text), where: (path) => path, cwd: ROOT, stdout: fd });
  } finally {
    closeSync(fd);
  }
  return { red, out: readFileSync(shown, 'utf8') + written, events };
}

const recorded = (events: string): { type: string; data: any }[] => readFileSync(events, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

async function* replayed(events: { type: string; data: any }[]) {
  for (const e of events) yield e;
}

// In a whole run the runner sets this variable for every test file, and judgeRun would hold the made-up run to the run-time tie, which no such run can meet.
async function judgedAlone(events: { type: string; data: any }[]) {
  const tie = process.env.LAWCHECK_TIE;
  delete process.env.LAWCHECK_TIE;
  try {
    return await judgeRun(replayed(events), { system: 'linux', started: null, target: 0 });
  } finally {
    if (tie !== undefined) process.env.LAWCHECK_TIE = tie;
  }
}

const LATE_FIRST = 'test 1: past its budget in the run, quick alone';

// A round over a file whose late test would pass alone and whose file fails in another way: red, the late test never runs alone, and the recording is red as a merge reads it. A process killed before its events reached the runner leaves no late mark to name.
async function redForMore(dir: string, files: string[], marked = true): Promise<void> {
  const { red, out, events } = round(dir, files);
  assert.equal(red, true, out);
  assert.equal(runsOf(dir, 0), 1, out);
  if (marked) assert.match(out, /\nnot run alone: the run is red for more than time\nRED      test 1: past its budget in the run, quick alone  .*: \d+ ms in the run, past its budget of 1000 ms; alone: the run is red for more than time, so the test did not run alone\nthe run is red\n$/);
  else assert.doesNotMatch(out, /once more alone, after the run/);
  assert.equal((await judgedAlone(recorded(events))).red, true);
}

test('test 1503: a test that fails only its time budget runs once more alone, and a green second run lists it as slow under load, counts it once and leaves the run green, in the output and in the record', async () => {
  await inTemp(async (dir) => {
    const file = madeUp(dir, 'made-up', [timed(dir, 0, LATE_FIRST, { slow: 'first' })]);
    const { red, out, events } = round(dir, [file]);
    assert.equal(red, false, out);
    assert.equal(runsOf(dir, 0), 2);
    assert.match(out, /ran 1 test files, 1 tests: 0 passed, 0 failed, 1 past its budget, to run once more alone/);
    assert.match(out, /LATE     test 1  .*made-up\.test\.mjs\ngot      harness-6: the test took \d+ ms, past its budget of 1000 ms \(tests\/numbers\.ts\)\n/);
    assert.match(out, /\nonce more alone, after the run\nslow under load  test 1: past its budget in the run, quick alone  .*made-up\.test\.mjs: \d+ ms in the run, past its budget of 1000 ms; \d+ ms alone, so it counts once, as passed\nthe run is green/);
    assert.doesNotMatch(out, /RED /);
    const all = recorded(events);
    const second = all.filter((e) => e.type === ALONE);
    assert.equal(second.length, 1);
    assert.equal(second[0]!.data.passed, true);
    assert.equal(failedTests(all), 0);
    const merged = await judgedAlone(all);
    assert.equal(merged.red, false, merged.text);
    assert.match(merged.text, /ran 1 test files, 1 tests: 1 passed, 0 failed\n/);
    assert.match(merged.text, /slow under load: past the budget in the run, green once more alone\nslow under load  test 1: /);
    const unsettled = await judgedAlone(all.filter((e) => e.type !== ALONE));
    assert.equal(unsettled.red, true);
    assert.match(unsettled.text, /ran 1 test files, 1 tests: 0 passed, 1 failed\n/);
    assert.match(unsettled.text, /RED      test 1 .*\n(.*\n)*got      harness-6: the test took \d+ ms, past its budget of 1000 ms \(tests\/numbers\.ts\)\nalone    no second run alone is recorded/);
  });
});

test('test 1504: a test red on an assertion is never run again, even past its budget, and a time-only red whose second run alone is red keeps the run red', async () => {
  await inTemp(async (dir) => {
    const slow = round(dir, [madeUp(dir, 'slow', [timed(dir, 2, 'test 2: past its budget in the run and alone', { slow: 'always' })])]);
    assert.equal(slow.red, true, slow.out);
    assert.equal(runsOf(dir, 2), 2);
    assert.match(slow.out, /LATE     test 2  /);
    assert.match(slow.out, /\nRED      test 2: past its budget in the run and alone  .*: \d+ ms in the run, past its budget of 1000 ms; alone: harness-6: the test took \d+ ms, past its budget of 1000 ms/);
    assert.match(slow.out, /the run is red\n$/);
    const all = recorded(slow.events);
    assert.deepEqual(all.filter((e) => e.type === ALONE).map((e) => [e.data.name, e.data.passed]), [['test 2: past its budget in the run and alone', false]]);
    const merged = await judgedAlone(all);
    assert.equal(merged.red, true);
    assert.match(merged.text, /RED      test 2 .*\n(.*\n)*alone    harness-6: the test took/);
    const asserted = round(dir, [madeUp(dir, 'asserted', [timed(dir, 3, 'test 3: red on an assertion and past its budget', { slow: 'always', body: ['assert.equal(runs, 0);'] })])]);
    assert.equal(asserted.red, true, asserted.out);
    assert.equal(runsOf(dir, 3), 1);
    assert.match(asserted.out, /RED      test 3  .*asserted\.test\.mjs\n(.*\n)*got      Expected values to be strictly equal/);
    assert.doesNotMatch(asserted.out, /LATE |once more alone|not run alone/);
    assert.equal((await judgedAlone(recorded(asserted.events))).red, true);
  });
});

test('test 1505: a late test does not run alone, and the run stays red, when a test of its file throws or rejects after it ended', async () => {
  await inTemp(async (dir) => {
    await redForMore(dir, [madeUp(dir, 'thrown', [timed(dir, 0, LATE_FIRST, { slow: 'first' }), timed(dir, 4, 'test 4: throws after it ended', { slow: 'never', body: ["setTimeout(() => { throw new Error('thrown after the test ended'); }, 20);"] })])]);
    rmSync(join(dir, 'runs-0.log'));
    await redForMore(dir, [madeUp(dir, 'rejected', [timed(dir, 0, LATE_FIRST, { slow: 'first' }), timed(dir, 5, 'test 5: rejects after it ended', { slow: 'never', body: ["setTimeout(() => { Promise.reject(new Error('rejected after the test ended')); }, 20);"] })])]);
  });
});

test('test 1506: a late test does not run alone, and the run stays red, when a test of its file sets the exit code of its process', async () => {
  await inTemp(async (dir) => {
    await redForMore(dir, [madeUp(dir, 'exit-code', [timed(dir, 0, LATE_FIRST, { slow: 'first' }), timed(dir, 6, 'test 6: sets the exit code', { slow: 'never', body: ['process.exitCode = 1;'] })])]);
  });
});

test('test 1507: a late test does not run alone, and the run stays red, when the process of its file is killed after its tests', async () => {
  await inTemp(async (dir) => {
    await redForMore(dir, [madeUp(dir, 'killed', [timed(dir, 0, LATE_FIRST, { slow: 'first' }), ["after(() => { process.on('exit', () => process.kill(process.pid, 'SIGKILL')); });"]])]);
  });
});

test('test 1508: a late test does not run alone, and the run stays red, when a test inside a describe of another file is red', async () => {
  await inTemp(async (dir) => {
    const inside = madeUp(dir, 'inside', [["describe('test 8: a describe', () => {", ...timed(dir, 8, 'test 8: red inside it', { slow: 'never', body: ['assert.equal(runs, 0);'] }).map((line) => `  ${line}`), '});']]);
    await redForMore(dir, [madeUp(dir, 'late', [timed(dir, 0, LATE_FIRST, { slow: 'first' })]), inside]);
  });
});

test('test 1602: a test red inside a describe, at any depth, is named, counted and given its command to run it again, in the run and in the merge of its record', async () => {
  await inTemp(async (dir) => {
    const file = madeUp(dir, 'described', [[
      "describe('test 8: a describe', () => {",
      "  test('red with no id of its own', () => assert.equal(1, 2));",
      "  test('green beside it', () => assert.ok(true));",
      "  describe('deeper', () => { test('test 9: red further down', () => assert.equal(3, 4)); });",
      '});',
      "test('test 10: a test with a red test inside', async (t) => { await t.test('inside', () => assert.equal(5, 6)); });",
    ]]);
    const { red, out, events } = round(dir, [file]);
    assert.equal(red, true, out);
    const merged = await judgedAlone(recorded(events));
    for (const text of [out, merged.text]) {
      assert.match(text, /^ran 1 test files, 3 tests: 0 passed, 3 failed/m);
      assert.match(text, /^RED {6}test 8 {2}.*described\.test\.mjs\n(.*\n)*?rerun {4}npm run t -- 'test 8'$/m);
      assert.match(text, /^RED {6}test 9 {2}.*described\.test\.mjs\n(.*\n)*?rerun {4}npm run t -- 'test 9'$/m);
      assert.match(text, /^RED {6}test 10 {2}.*described\.test\.mjs\n(.*\n)*?got {6}1 subtest failed$/m);
    }
    assert.equal(failedTests(recorded(events)), 3);
    const helper = join(dir, 'helper.mjs');
    writeFileSync(helper, "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nexport const declared = () => test('test 12: red in a helper', () => assert.equal(1, 2));\n");
    const hooked = round(dir, [
      madeUp(dir, 'hooked', [["describe('test 13: its hook fails too', () => { after(() => { throw new Error('the hook'); }); test('test 14: red beside it', () => assert.equal(1, 2)); });"]]),
      madeUp(dir, 'elsewhere', [["import { declared } from './helper.mjs';", "describe('test 15: declares through a helper', () => { declared(); });"]]),
    ]);
    const judged = await judgedAlone(recorded(hooked.events));
    for (const text of [hooked.out, judged.text]) for (const id of ['test 13', 'test 14', 'test 15']) assert.match(text, new RegExp(`^RED {6}${id} {2}`, 'm'));
    assert.equal(judged.red, true);
    assert.equal(failedTests(recorded(hooked.events)), 3);
  });
});

test('test 1603: a test past its budget that also fails another check of the harness is red at once and never runs alone', async () => {
  await inTemp(async (dir) => {
    const lines = timed(dir, 0, 'test 11: slow and asserting nothing', { slow: 'first' }).filter((line) => !line.includes('assert.'));
    const { red, out, events } = round(dir, [madeUp(dir, 'unasserted', [lines])]);
    assert.equal(red, true, out);
    assert.equal(runsOf(dir, 0), 1, out);
    assert.match(out, /got {6}harness-count: the test made no assertion\n {9}the test took \d+ ms, past its budget of 1000 ms/);
    assert.doesNotMatch(out, /LATE |once more alone|not run alone/);
    assert.equal(recorded(events).filter((e) => e.type === ALONE).length, 0);
  });
});

test('test 1907: a run that gives its answer and never ends turns its test red at once, which never runs alone and never counts as slow under load', async () => {
  await inTemp(async (dir) => {
    const hangs = join(dir, 'hangs.mjs');
    writeFileSync(hangs, "process.stdout.write('{}\\n');\nsetTimeout(() => {}, 60000);\n");
    const harness = pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href;
    const lines = [`test('test 12: a run that hangs', async () => {`, `  appendFileSync(join(${JSON.stringify(dir)}, 'runs-0.log'), 'run\\n');`, `  const { startProgram, testFolder } = await import(${JSON.stringify(harness)});`, '  const own = testFolder();', `  try { assert.equal((await startProgram([${JSON.stringify(hangs)}], own.dir, process.env).ended).code, 0); } finally { own.remove(); }`, '});'];
    const { red, out, events } = round(dir, [madeUp(dir, 'hangs', [lines])]);
    assert.equal(red, true, out);
    assert.equal(runsOf(dir, 0), 1, out);
    assert.match(out, /got {6}harness-6: the run did not end within its budget of 1000 ms; .*: it gave its answer and hung/);
    assert.doesNotMatch(out, /LATE |once more alone|not run alone|slow under load/);
    assert.equal(recorded(events).filter((e) => e.type === ALONE).length, 0);
  });
});

test('test 1604: with --repeat, a second run alone that is red in any round stays red in the record, whatever a later round says', async () => {
  await inTemp(async (dir) => {
    const { events } = round(dir, [madeUp(dir, 'repeated', [timed(dir, 0, LATE_FIRST, { slow: 'first' })])]);
    const all = recorded(events);
    const green = all.find((e) => e.type === ALONE)!;
    const red = { type: ALONE, data: { ...green.data, passed: false, error: 'red in this round' } };
    const rest = all.filter((e) => e !== green);
    for (const rounds of [[red, green], [green, red], [green, red, green]]) {
      const merged = await judgedAlone([...rest, ...rounds]);
      assert.equal(merged.red, true, merged.text);
      assert.match(merged.text, /^alone {4}red in this round$/m);
    }
    assert.equal((await judgedAlone([...rest, green, green])).red, false);
  });
});
