import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { failedTests, judge, judgeShards, mergeProblems, parseRunStarted, profile, readShards, summary, tied, type Event, type Judge, type Shard } from '../harness/merge.ts';
import { judgeRun } from '../harness/reporter.ts';
import { startProgram, testFolder } from '../harness/tool.ts';
import { perPushFiles, ROOT } from '../harness/sets.ts';
import { repoPath, SYSTEMS, type Plan } from '../harness/shards.ts';
import { ok, recorded, shard } from './shards-bench.ts';

test('question 95: the merge of one system finds a shard that did not report, a file run twice or by no shard, and a failed shard', () => {
  const files = ['tests/unit/a.test.ts', 'tests/unit/b.test.ts', 'tests/unit/c.test.ts'];
  const plan: Plan = { measured: {}, shards: { linux: [[files[0]!, files[1]!], [files[2]!]], win32: [files], darwin: [files] } };
  assert.deepEqual(mergeProblems({ system: 'linux', plan }, [shard(1, 2, [files[0]!, files[1]!]), shard(2, 2, [files[2]!])], files), []);
  assert.deepEqual(mergeProblems({ system: 'linux', plan }, [shard(1, 2, [files[0]!, files[1]!])], files), [
    'shard 2 of 2 on linux did not report: it was cancelled, skipped or never ran',
    'tests/unit/c.test.ts ran in no shard on linux',
  ]);
  assert.deepEqual(mergeProblems({ system: 'linux', plan }, [shard(1, 2, [files[0]!, files[1]!]), shard(2, 2, [files[2]!, files[0]!])], files), ['tests/unit/a.test.ts ran in shards 1 and 2 on linux']);
  assert.deepEqual(mergeProblems({ system: 'linux', plan }, [shard(1, 2, [files[0]!, files[1]!], 1), shard(2, 2, [files[2]!])], files), ['shard 1 of 2 on linux failed (exit 1)']);
  assert.deepEqual(mergeProblems({ system: 'linux', plan }, [shard(1, 3, [files[0]!, files[1]!]), shard(2, 2, [files[2]!])], files), ['shard 1 ran as one of 3, and the plan has 2 for linux']);
  const failing = shard(2, 2, [files[2]!]);
  failing.events = [{ type: 'test:fail', data: { file: join(ROOT, files[2]!), name: 'c', nesting: 0, details: { error: { failureType: 'testCodeFailure' } } } }];
  assert.equal(failedTests([...shard(1, 2, files).events, ...failing.events]), 1);
});

test('question 95: the merge of Windows or macOS finds a selected test that did not run, one that ran twice, and one that is not selected', () => {
  const files = ['tests/unit/a.test.ts'];
  const plan: Plan = { measured: {}, shards: { linux: [files], win32: [files], darwin: [files] } };
  const run = (names: string[]): Shard => ({ meta: { system: 'win32', node: 'v24', shard: 1, of: 1, files, started: 0, ended: 1, status: 0 }, events: names.map((n) => ok(files[0]!, n)) });
  const selected = [{ file: files[0]!, test: 'test 1: a' }, { file: files[0]!, test: 'test 2: b' }];
  assert.deepEqual(mergeProblems({ system: 'win32', plan }, [run(['test 1: a', 'test 2: b'])], files, selected), []);
  assert.deepEqual(mergeProblems({ system: 'win32', plan }, [run(['test 1: a', 'test 1: a', 'test 3: c'])], files, selected), [
    'tests/unit/a.test.ts > test 1: a ran 2 times on win32',
    'tests/unit/a.test.ts > test 2: b is selected for win32 and did not run',
    'tests/unit/a.test.ts > test 3: c ran on win32, and PLATFORM_TESTS does not select it there',
  ]);
});

async function* replay(events: Event[]): AsyncGenerator<Event> {
  for (const e of events) yield e;
}

test('question 95: the merge reads a shard recorded on Windows against the root it recorded, from a checkout on another system', () => {
  assert.equal(repoPath('D:\\a\\Lawcheck\\Lawcheck\\tests\\unit\\a.test.ts', 'D:\\a\\Lawcheck\\Lawcheck\\'), 'tests/unit/a.test.ts');
  assert.equal(repoPath('file:///D:/a/Lawcheck/Lawcheck/tests/unit/a.test.ts', 'd:\\a\\Lawcheck\\Lawcheck'), 'tests/unit/a.test.ts');
  assert.equal(repoPath('/Users/runner/work/Lawcheck/Lawcheck/tests/unit/a.test.ts', '/Users/runner/work/Lawcheck/Lawcheck/'), 'tests/unit/a.test.ts');
  assert.equal(repoPath('/elsewhere/tests/unit/a.test.ts', '/Users/runner/work/Lawcheck/Lawcheck/'), '/elsewhere/tests/unit/a.test.ts');
  const files = ['tests/unit/a.test.ts'];
  const root = 'D:\\a\\Lawcheck\\Lawcheck\\';
  const dir = recorded([{ meta: { system: 'win32', node: 'v24', root, shard: 1, of: 1, files, started: 0, ended: 1, status: 0 }, events: [{ type: 'test:pass', data: { file: `${root}tests\\unit\\a.test.ts`, name: 'test 1: a', nesting: 0, details: { duration_ms: 5 } } }] }]);
  try {
    const { shards, problems } = readShards(dir);
    assert.deepEqual(problems, []);
    const plan: Plan = { measured: {}, shards: { linux: [files], win32: [files], darwin: [files] } };
    assert.deepEqual(mergeProblems({ system: 'win32', plan }, shards, files, [{ file: files[0]!, test: 'test 1: a' }]), []);
    assert.equal(shards[0]!.events[0]!.data.file, join(ROOT, files[0]!));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('question 95: the reporter judges a run against the SLOW_TESTS of the system it ran on, not of the machine that reads it', async () => {
  const key = 'tests/acceptance/cli.test.ts > test 38: the base';
  const events: Event[] = [{ type: 'test:pass', data: { file: join(ROOT, 'tests/acceptance/cli.test.ts'), name: 'test 38: the base', nesting: 0, details: { duration_ms: 4_400 } } }];
  const on = async (system: 'linux' | 'win32') => (await judgeRun(replay(events), { system, started: null, target: 0 })).text;
  assert.doesNotMatch(await on('win32'), /no entry in SLOW_TESTS/);
  assert.match(await on('linux'), new RegExp(`no entry in SLOW_TESTS for linux\\n +4400 ms  ${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
});

test('question 95: the merge of Windows or macOS counts a selected test that skipped or is todo as not run, unless PLATFORM_SKIPS skips it whole there', () => {
  const file = 'tests/acceptance/law.test.ts';
  const excused = 'check-slice §6: a law that cannot be read is law-invalid';
  const plan: Plan = { measured: {}, shards: { linux: [[file]], win32: [[file]], darwin: [[file]] } };
  const run = (system: 'win32' | 'darwin', events: Event[]): Shard => ({ meta: { system, node: 'v24', shard: 1, of: 1, files: [file], started: 0, ended: 1, status: 0 }, events });
  const event = (name: string, extra: Record<string, unknown>): Event => ({ type: 'test:pass', data: { file: join(ROOT, file), name, nesting: 0, details: { duration_ms: 1 }, ...extra } });
  const selected = [{ file, test: 'test 1: a' }, { file, test: 'test 2: b' }, { file, test: excused }];
  const events = [event('test 1: a', { skip: true }), event('test 2: b', { todo: true }), event(excused, { skip: 'chmod on Windows sets only the read-only flag' })];
  assert.deepEqual(mergeProblems({ system: 'win32', plan }, [run('win32', events)], [file], selected), [
    `${file} > test 1: a is selected for win32 and was skipped, so it did not run, and PLATFORM_SKIPS does not excuse it there`,
    `${file} > test 2: b is selected for win32 and was marked todo, so it did not run, and PLATFORM_SKIPS does not excuse it there`,
  ]);
  assert.ok(mergeProblems({ system: 'darwin', plan }, [run('darwin', events)], [file], selected).includes(`${file} > ${excused} is selected for darwin and was skipped, so it did not run, and PLATFORM_SKIPS does not excuse it there`));
});

test('question 95: the merge fails whenever the reporter judges the merged run red, and passes the run the reporter passes', async () => {
  const files = ['tests/unit/a.test.ts'];
  const plan: Plan = { measured: {}, shards: { linux: [files], win32: [files], darwin: [files] } };
  const clean = [shard(1, 1, files)];
  const untied: Judge = async (events, options) => {
    const tie = process.env.LAWCHECK_TIE;
    delete process.env.LAWCHECK_TIE;
    try {
      return await judgeRun(events, options);
    } finally {
      if (tie !== undefined) process.env.LAWCHECK_TIE = tie;
    }
  };
  assert.equal((await judgeShards({ system: 'linux', plan }, clean, files, { verdict: untied })).failed, false);
  const whole = await judgeShards({ system: 'linux', plan }, clean, files);
  assert.equal(whole.failed, true);
  assert.match(whole.text, /^RED {6}the run-time tie of question 79$/m);
  const red = await judgeShards({ system: 'linux', plan }, clean, files, { verdict: async () => ({ text: 'RED      a whole-run verdict of the reporter', red: true }) });
  assert.equal(red.failed, true);
  assert.match(red.text, /^RED {6}a whole-run verdict of the reporter$/m);
  assert.match(red.text, /^FAIL {2}the commit set on linux/m);
  const failing = shard(1, 1, files);
  failing.events = [{ type: 'test:fail', data: { file: join(ROOT, files[0]!), name: 'test 1: a', nesting: 0, details: { error: { failureType: 'testCodeFailure' } } } }];
  assert.equal((await judgeRun(replay(failing.events), { system: 'linux', started: null, target: 0 })).red, true);
  assert.equal((await judgeShards({ system: 'linux', plan }, [failing], files, { verdict: untied })).failed, true);
});

test('question 95: the merge times a system as its wall time, from the first shard\'s start to the last one\'s end, beside the time summed over the shards', async () => {
  const files = ['tests/unit/a.test.ts', 'tests/unit/b.test.ts'];
  const plan: Plan = { measured: {}, shards: { linux: [[files[0]!], [files[1]!]], win32: [files], darwin: [files] } };
  const one = shard(1, 2, [files[0]!]);
  const two = shard(2, 2, [files[1]!]);
  one.meta.started = 1_000_000; one.meta.ended = 1_100_000;
  two.meta.started = 1_050_000; two.meta.ended = 1_150_000;
  const judged = await judgeShards({ system: 'linux', plan }, [one, two], files);
  assert.match(judged.text, /; 150 s of wall time from the first shard's start to the last one's end, 200 s summed over the shards$/m);
  assert.match(judged.text, /^ran 2 test files, 2 tests: 2 passed, 0 failed, in 150\.\d s$/m);
  const written = profile('linux', [one, two]);
  assert.equal(written.wall_ms, 150_000);
  assert.equal(written.summed_ms, 200_000);
  assert.deepEqual(written.shards.map((s) => [s.shard, s.started, s.ended]), [[1, 1_000_000, 1_100_000], [2, 1_050_000, 1_150_000]]);
  assert.match(summary('linux', [one, two], false), /^150 s of wall time, from the first shard's start to the last one's end; 200 s summed over 2 shards; the slowest, shard 1, took 100 s\.$/m);
});

test('question 95: the merge times a system from the start of the run to its own verdict, beside the shards\' wall time, in its text, its summary and its profile', async () => {
  const files = ['tests/unit/a.test.ts'];
  const dir = recorded([{ meta: { system: 'linux', node: 'v24', shard: 1, of: 1, files, started: 1_000_000, ended: 1_076_000, status: 0 }, events: [ok(files[0]!, 'test 1: a')] }]);
  const out = testFolder('lawcheck-merge-out-').dir;
  try {
    const runStarted = parseRunStarted('2026-11-16T01:50:00Z')!;
    const judged = await judge(dir, 'linux', { profile: join(out, 'profile.json'), summary: join(out, 'summary.md'), runStarted, now: () => runStarted + 262_000 });
    assert.match(judged.text, /^262 s from the start of the run to this verdict, against 76 s of wall time of the shards$/m);
    assert.match(readFileSync(join(out, 'summary.md'), 'utf8'), /^76 s of wall time, from the first shard's start to the last one's end; 76 s summed over 1 shards; the slowest, shard 1, took 76 s\. 262 s from the start of the run to this verdict, the build, the setup and the merge included\.$/m);
    const written = JSON.parse(readFileSync(join(out, 'profile.json'), 'utf8')) as { wall_ms: number; run_ms: number | null };
    assert.deepEqual([written.wall_ms, written.run_ms], [76_000, 262_000]);
    const without = await judge(dir, 'linux', { profile: join(out, 'without.json') });
    assert.doesNotMatch(without.text, /from the start of the run/);
    assert.equal((JSON.parse(readFileSync(join(out, 'without.json'), 'utf8')) as { run_ms: number | null }).run_ms, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

const unreadable = "The start of the run could not be read, so only the wall time of the shards is given: 76 s from the first shard's start to the last one's end.";

test('question 95: when the call that reads the start of the run fails, the merge says so and gives the shards\' time, and its verdict is the tests\' verdict, as when the call works', async () => {
  const files = ['tests/unit/a.test.ts'];
  const meta = { system: 'linux', node: 'v24', shard: 1, of: 1, files, started: 1_000_000, ended: 1_076_000 };
  const green = recorded([{ meta: { ...meta, status: 0 }, events: [ok(files[0]!, 'test 1: a')] }]);
  const red = recorded([{ meta: { ...meta, status: 1 }, events: [{ type: 'test:fail', data: { file: join(ROOT, files[0]!), name: 'test 1: a', nesting: 0, details: { error: { failureType: 'testCodeFailure' } } } }] }]);
  const out = testFolder('lawcheck-merge-out-').dir;
  const merge = (dir: string, started: string | null) => startProgram([join(ROOT, 'tests', 'harness', 'merge.ts'), dir, '--system', 'linux', '--profile', join(out, 'profile.json'), '--summary', join(out, 'summary.md'), ...(started === null ? [] : ['--run-started', started])], ROOT, {}).ended;
  try {
    for (const [name, dir] of [['a shard that ran fewer files than the plan has', green], ['a failed test', red]] as const) {
      writeFileSync(join(out, 'summary.md'), '');
      const without = await merge(dir, null);
      assert.equal(without.code, 1, name);
      writeFileSync(join(out, 'summary.md'), '');
      const working = await merge(dir, new Date(Date.now() - 262_000).toISOString().replace(/\.\d+Z$/, 'Z'));
      assert.equal(without.stderr, '', `${name}, no start given`);
      assert.equal(working.stderr, '', `${name}, the call works`);
      assert.equal(working.code, without.code, `${name}, the call works`);
      assert.ok(working.stdout.startsWith(without.stdout), name);
      assert.match(working.stdout.slice(without.stdout.length), /^\d+ s from the start of the run to this verdict, against 76 s of wall time of the shards\n$/);
      assert.match(readFileSync(join(out, 'summary.md'), 'utf8'), /\d+ s from the start of the run to this verdict, the build, the setup and the merge included\.\n\n$/);
      assert.ok((JSON.parse(readFileSync(join(out, 'profile.json'), 'utf8')) as { run_ms: number }).run_ms > 200_000);
      for (const value of ['', 'null', 'gh: HTTP 502']) {
        writeFileSync(join(out, 'summary.md'), '');
        const failing = await merge(dir, value);
        assert.equal(failing.code, without.code, `${name}, the call failed with ${JSON.stringify(value)}: ${failing.stderr}`);
        assert.equal(failing.stderr, '', `${name}, the call failed with ${JSON.stringify(value)}`);
        assert.equal(failing.stdout, `${without.stdout}${unreadable}\n`);
        assert.ok(readFileSync(join(out, 'summary.md'), 'utf8').endsWith(` ${unreadable}\n\n`));
        assert.equal((JSON.parse(readFileSync(join(out, 'profile.json'), 'utf8')) as { run_ms: number | null }).run_ms, null);
      }
    }
  } finally {
    rmSync(green, { recursive: true, force: true });
    rmSync(red, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('question 95: the start of a run is read from the timestamp GitHub gives, and an empty or other value is no start', () => {
  assert.equal(parseRunStarted('2026-11-16T01:50:00Z'), Date.UTC(2026, 10, 16, 1, 50, 0));
  assert.equal(parseRunStarted('2026-11-16T01:50:00.250Z'), Date.UTC(2026, 10, 16, 1, 50, 0, 250));
  for (const value of ['', 'null', '1763257800', '2026-11-16', '2026-11-16T01:50:00+01:00', '2026-13-45T99:99:99Z']) assert.equal(parseRunStarted(value), null, JSON.stringify(value));
});

test('question 95: the run-time tie of tests/contract/tie.ts judges only the merged run of Linux, which runs the whole commit set; Windows and macOS are judged without it, whatever the environment held', async () => {
  const seen: Record<string, string | undefined> = {};
  const before = process.env.LAWCHECK_TIE;
  process.env.LAWCHECK_TIE = '1';
  try {
    for (const system of SYSTEMS) {
      const files = perPushFiles(system);
      const one: Shard = { meta: { system, node: 'v24', shard: 1, of: 1, files, started: 0, ended: 1, status: 0 }, events: [] };
      await judgeShards({ system, plan: { measured: {}, shards: { [system]: [files] } } }, [one], files, { verdict: async () => { seen[system] = process.env.LAWCHECK_TIE; return { text: '', red: false }; } });
      assert.equal(process.env.LAWCHECK_TIE, '1', `${system}: the environment is given back`);
    }
  } finally {
    if (before === undefined) delete process.env.LAWCHECK_TIE; else process.env.LAWCHECK_TIE = before;
  }
  assert.deepEqual(seen, { linux: '1', win32: undefined, darwin: undefined });
  assert.deepEqual(SYSTEMS.map((system) => tied(system, perPushFiles(system))), [true, false, false]);
});

test('test 1601: a shard run again counts by its last attempt, and a shard whose last attempt recorded nothing is red', async () => {
  const files = ['tests/unit/a.test.ts'];
  const meta = { system: 'linux', node: 'v24', shard: 1, of: 1, files, started: 0, ended: 1 };
  const red: Event = { type: 'test:fail', data: { file: join(ROOT, files[0]!), name: 'test 1: a', nesting: 0, details: { error: { failureType: 'testCodeFailure' } } } };
  const first = recorded([{ meta: { ...meta, status: 1 }, events: [red] }]);
  const second = recorded([{ meta: { ...meta, status: 0 }, events: [ok(files[0]!, 'test 1: a')] }]);
  const dir = testFolder('lawcheck-attempts-').dir;
  try {
    cpSync(first, join(dir, 'attempt-1'), { recursive: true });
    cpSync(second, join(dir, 'attempt-2'), { recursive: true });
    const again = readShards(dir);
    assert.deepEqual(again.problems, []);
    assert.deepEqual(again.shards.map((s) => [s.meta.status, s.events.map((e) => e.type)]), [[0, ['test:pass']]]);
    mkdirSync(join(dir, 'attempt-10'));
    writeFileSync(join(dir, 'attempt-10', 'tried-1'), '');
    assert.deepEqual(readShards(dir), { shards: [], problems: ['shard 1 wrote no recording in attempt 10, its last one'] });
    const judged = await judge(dir, 'linux');
    assert.equal(judged.failed, true);
    assert.match(judged.text, /^got {6}shard 1 wrote no recording in attempt 10, its last one$/m);
  } finally {
    for (const folder of [first, second, dir]) rmSync(folder, { recursive: true, force: true });
  }
});
