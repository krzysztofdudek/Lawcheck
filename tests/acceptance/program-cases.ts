import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { counted, gitAlone, whyOf } from './fake-reviewer.ts';
import { alive, CLI, F, F_PATH, lawcheck, lawcheckAt, PROMPT_F, run, SECOND, startLawcheck, withR, write } from './helpers.ts';
import { platformSkip, waitUntil } from '../harness/tool.ts';
import { HELD_OUTPUT_RUN_MS, LATE_ANSWER_MS, LIST_DELAY_MS, PROGRAM_TIMEOUT_RUN_MS, SHARED_TIMEOUT_S } from '../numbers.ts';
import { AGAIN, after, binaryOf, configOf, fakeEnv, PASSED, POLICY, record, SIGN_IN_KEYS, stopped, UNREACHABLE, type Program } from './program-bench.ts';
import { ownProcesses } from './own-processes.ts';

export interface Bench {
  program: Program;
  upper: string;
  answerKey: string;
  called: string;
  told: string;
}

export function benchOf(program: Program): Bench {
  const upper = program.name.toUpperCase();
  return {
    program,
    upper,
    answerKey: `FAKE_${upper}_ANSWER`,
    called: `lawcheck: 1 reviewer call to ${program.provider}\n`,
    told: `ask the user to do what ${program.name} says, such as signing in or setting reviewer.model in .lawcheck/config.yaml to a model ${program.name} has`,
  };
}

type Case = [string, () => Promise<void>];

function simple({ program, called }: Bench, mode: string, message: string, next: string): Case {
  return [
    mode,
    () =>
      withR(async (r, dir) => {
        write(r, F_PATH, F);
        const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, mode) });
        assert.equal(result.stdout, after(stopped(UNREACHABLE(message), 'reviewer-unreachable', `${next}, ${AGAIN}`), 1));
        assert.equal(result.stderr, called);
        assert.equal(result.code, 2);
        assert.equal(counted(join(dir, 'asked.txt')), mode === 'expired' ? 0 : 1);
      }, configOf(program.provider)),
  ];
}

// A program that lists its MCP servers spends one start of itself of the timeout on the list before the call; under a machine load of about 11 that start took more than the second the others get, and the call ended in the list (issue 142). SHARED_TIMEOUT_S holds the list inside the timeout, so the call is what times out.
const pastSecondsOf = (program: Program): number => (program.lists ? SHARED_TIMEOUT_S : 1);

export function pastTimeout({ program }: Bench): Promise<void> {
  const pastSeconds = pastSecondsOf(program);
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const running = startLawcheck(r, ['check', '--review', '--base', 'main'], { env: fakeEnv(program, dir, 'sleep') });
    await running.output(/error\[reviewer-unreachable\]/, 'stdout');
    const shown = Date.now();
    const result = await running.ended;
    const next = `run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now ${pastSeconds}) in .lawcheck/config.yaml, ${AGAIN}`;
    assert.equal(result.stdout, after(stopped(UNREACHABLE(`${program.name} gave no answer within ${pastSeconds} seconds`), 'reviewer-unreachable', next), 1));
    assert.equal(result.code, 2);
    const seen = record(dir);
    assert.ok(shown - seen.at < PROGRAM_TIMEOUT_RUN_MS + (pastSeconds - 1) * 1000, `${shown - seen.at} ms from the start of ${program.name} to the error line, where the kill grace alone is 5 seconds after a timeout of ${pastSeconds}`);
    assert.ok(await waitUntil(() => !alive(seen.pid) && !alive(seen.child!), 'LEFTOVER_GRACE_MS'), 'the fake or its child is alive');
    assert.ok(await waitUntil(() => !existsSync(seen.cwd), 'LEFTOVER_GRACE_MS'), seen.cwd);
  }, configOf(program.provider, `  timeout: ${pastSeconds}\n`));
}

export function heldOutput({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    if (platformSkip('a child that left the group') !== null) return;
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'setsid') });
    const seen = record(dir);
    const own = ownProcesses();
    own.own(seen.child!);
    try {
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      assert.ok(result.ms < HELD_OUTPUT_RUN_MS, `${result.ms} ms`);
      assert.ok(await waitUntil(() => own.gone(seen.child!), 'LEFTOVER_GRACE_MS'), 'the child is alive');
    } finally {
      own.end();
    }
  }, configOf(program.provider));
}

function badAnswerCase({ program, answerKey, called }: Bench, what: 'fine' | 'cut' | 'large'): Case {
  return [
    `a bad answer: ${what}`,
    () =>
      withR(async (r, dir) => {
        write(r, F_PATH, F);
        const env = what === 'fine' ? fakeEnv(program, dir, 'answer', { [answerKey]: 'fine' }) : fakeEnv(program, dir, what);
        const result = await run(r, null, ['--review', '--base', 'main'], { env });
        const lines = result.stdout.split('\n');
        assert.ok(lines[2]!.startsWith('src/core/refund.ts  error[reviewer-bad-answer]  clear-errors: the answer is no verdict twice ('), result.stdout.slice(0, 500));
        assert.equal(result.stdout, after(stopped(lines[2]!, 'reviewer-bad-answer', 'run the same command again; what was answered is kept, so it asks only the rest'), 2));
        assert.equal(result.stderr, called);
        assert.equal(result.code, 2);
        assert.equal(counted(join(dir, 'asked.txt')), 2);
      }, configOf(program.provider)),
  ];
}

function startedCase({ program, called }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'answer') });
    assert.equal(result.stdout, SECOND);
    assert.equal(result.stderr, called);
    assert.equal(result.code, 1);
    const seen = record(dir);
    assert.deepEqual(seen.args, program.args('test-model', seen.args));
    assert.equal(seen.stdin, PROMPT_F);
    assert.deepEqual(seen.listing, []);
    assert.ok(!existsSync(seen.cwd), seen.cwd);
    assert.equal(counted(join(dir, 'listed.txt')), program.lists ? 1 : 0);
    if (program.name === 'gemini') {
      assert.equal(seen.policy, POLICY);
      assert.ok(!existsSync(seen.args[seen.args.indexOf('--policy') + 1]!));
    } else {
      assert.equal(seen.policy, null);
    }
  }, configOf(program.provider, '  model: test-model\n'));
}

function noModelCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'answer') });
    assert.equal(result.stdout, SECOND);
    assert.equal(result.code, 1);
    const seen = record(dir);
    assert.deepEqual(seen.args, program.args(null, seen.args));
  }, configOf(program.provider));
}

function proseCase({ program, answerKey, called }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'answer', { [answerKey]: 'Here it is.\n{"verdict":"pass","findings":[]}' }) });
    assert.equal(result.stdout, PASSED);
    assert.equal(result.stderr, called);
    assert.equal(result.code, 0);
  }, configOf(program.provider));
}

function hugeCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'huge') });
    const message = `${program.name} wrote more than 4 MiB on standard output, so its answer is not read`;
    assert.equal(result.stdout, after(stopped(UNREACHABLE(message), 'reviewer-unreachable', `check that the program ${binaryOf(dir, program)} is ${program.name}, ${AGAIN}`), 1));
    assert.equal(result.code, 2);
    assert.equal(counted(join(dir, 'asked.txt')), 1);
  }, configOf(program.provider));
}

function expiredCase({ program, told }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, 'src/core/big.ts', '// filler\n'.repeat(7000));
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'expired') });
    assert.equal(result.stdout, after(stopped('src/core/big.ts  error[reviewer-unreachable]  clear-errors: expired', 'reviewer-unreachable', `${told}, ${AGAIN}`), 1));
    assert.equal(result.code, 2);
  }, configOf(program.provider, '  max_chars: 120000\n'));
}

function escapeCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    if (platformSkip('a child that left the group') !== null) return;
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'escape') });
    const seen = record(dir);
    const own = ownProcesses();
    own.own(seen.child!);
    try {
      assert.equal(result.stdout, SECOND);
      assert.equal(result.code, 1);
      assert.ok(own.gone(seen.child!), 'the child is alive');
    } finally {
      own.end();
    }
  }, configOf(program.provider));
}

function noTempCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const missing = join(dir, 'missing');
    // try reads no change of git, which check copies an index for in the temporary directory before any review.
    const result = await lawcheck(r, ['try', 'clear-errors', F_PATH], fakeEnv(program, dir, 'answer', { TMPDIR: missing, TMP: missing, TEMP: missing }));
    const message = `a folder for ${program.name} cannot be made in ${missing} (ENOENT)`;
    const first = program.lists ? `${program.name} could not list its MCP servers: ${message}` : message;
    const fix = 'set TMPDIR (TEMP on Windows) to a folder that exists and can be written';
    assert.equal(result.stdout, after(stopped(UNREACHABLE(first), 'reviewer-unreachable', `${fix}, then run the same command again; try keeps no answer, so it makes every call again`), 1));
    assert.equal(result.code, 2);
  }, configOf(program.provider));
}

function doctorCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    const result = await lawcheck(r, ['doctor', '--base', 'main'], fakeEnv(program, dir, 'answer'));
    assert.ok(result.stdout.split('\n').includes(`ok  reviewer  1 reviewer rule; ${program.provider} can be called (lawcheck doctor --reviewer makes one call)`), result.stdout);
    assert.equal(result.code, 0);
    assert.ok(!existsSync(join(dir, 'record.json')));
    const asked = await lawcheck(r, ['doctor', '--base', 'main', '--reviewer'], fakeEnv(program, dir, 'answer'));
    assert.ok(asked.stdout.split('\n').includes(`ok  reviewer  1 reviewer rule; ${program.provider} answered a test call`), asked.stdout);
    assert.equal(asked.code, 0);
  }, configOf(program.provider));
}

function notOnPathCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: { PATH: gitAlone(dir) } });
    const error = `error[reviewer-unreachable]  ${program.provider} cannot be called: the program ${program.name} is not on PATH`;
    assert.equal(result.stdout, `lawcheck: ERROR  1 error\n\n${error}\n  why:  ${whyOf('reviewer-unreachable')}\n\nnext: install ${program.name}, or put the folder that holds it on PATH, then run lawcheck check --review --base main\n`);
    assert.equal(result.stderr, '');
    assert.equal(result.code, 2);
  }, configOf(program.provider));
}

function mcpOffCase({ program, upper }: Bench): Promise<void> {
  const listed = program.name === 'codex' ? '[{"name":"one","enabled":true},{"name":"off","enabled":false},{"name":"two-2"}]' : '{"mcpServers":{"one":{"source":"user","enabled":true},"off":{"enabled":false},"two-2":{"source":"plugin"}}}';
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--full', '--base', 'main'], { env: fakeEnv(program, dir, 'answer', { [`FAKE_${upper}_MCP`]: listed }) });
    assert.equal(result.code, 1, result.stdout);
    assert.equal(counted(join(dir, 'asked.txt')), 3);
    assert.equal(counted(join(dir, 'listed.txt')), 1);
    const seen = record(dir);
    assert.deepEqual(seen.args, program.args(null, seen.args, ['one', 'two-2']));
  }, configOf(program.provider));
}

function listFailsCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'list-fails') });
    assert.equal(result.stdout, after(stopped(UNREACHABLE(`${program.name} could not list its MCP servers: no config`), 'reviewer-unreachable', `run ${program.name} mcp list --json and fix what it says, ${AGAIN}`), 1));
    assert.equal(counted(join(dir, 'asked.txt')), 0);
  }, configOf(program.provider));
}

function keyCase({ program, told }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const secrets = Object.fromEntries(SIGN_IN_KEYS[program.name]!.map((variable) => [variable, `canary-${randomBytes(9).toString('hex')}`]));
    const masked = SIGN_IN_KEYS[program.name]!.map(() => '[key]').join(' and ');
    const failed = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'echo-error', secrets) });
    assert.equal(failed.stdout, after(stopped(UNREACHABLE(`Invalid API key: ${masked}`), 'reviewer-unreachable', `${told}, ${AGAIN}`), 1));
    const answered = await run(r, null, ['--review', '--base', 'main', '--json'], { env: fakeEnv(program, dir, 'echo-answer', secrets) });
    assert.equal(answered.code, 1, answered.stdout);
    const messages = JSON.parse(answered.stdout).findings.filter((f: { code: string }) => f.code === 'clear-errors').map((f: { message: string }) => f.message);
    assert.deepEqual(messages, [`the key is ${masked}`]);
    for (const value of Object.values(secrets)) assert.ok(!(failed.stdout + failed.stderr + answered.stdout + answered.stderr).includes(value), value);
  }, configOf(program.provider));
}

function sharedTimeoutCase({ program, upper }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    // A program the call gave up on is ended by the exit of the tool, so only a program shows that nothing of it stays.
    const result = await lawcheckAt(CLI, r, ['check', '--review', '--base', 'main'], { env: fakeEnv(program, dir, 'late', { [`FAKE_${upper}_LIST_DELAY`]: String(LIST_DELAY_MS), [`FAKE_${upper}_DELAY`]: String(LATE_ANSWER_MS) }) });
    const next = `run it once more; when it runs out of time again, ask the user to raise reviewer.timeout (now ${SHARED_TIMEOUT_S}) in .lawcheck/config.yaml, ${AGAIN}`;
    assert.equal(result.stdout, after(stopped(UNREACHABLE(`${program.name} gave no answer within ${SHARED_TIMEOUT_S} seconds`), 'reviewer-unreachable', next), 1));
    assert.equal(result.code, 2);
  }, configOf(program.provider, `  timeout: ${SHARED_TIMEOUT_S}\n`));
}

function oddServerCase({ program }: Bench): Promise<void> {
  return withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: fakeEnv(program, dir, 'answer', { FAKE_CODEX_MCP: '[{"name":"odd.name","enabled":true}]' }) });
    const message = 'codex would start the MCP server "odd.name", and a server whose name holds another character than a letter, a digit, _ or - cannot be switched off for one call';
    assert.equal(result.stdout, after(stopped(UNREACHABLE(message), 'reviewer-unreachable', `rename the server in ~/.codex/config.toml, or set enabled = false under [mcp_servers."odd.name"], ${AGAIN}`), 1));
    assert.equal(counted(join(dir, 'asked.txt')), 0);
  }, configOf(program.provider));
}

export function casesOf(b: Bench): Case[] {
  const { program, told } = b;
  const cases: Case[] = [
    ['a fail with lines, and how the program is started', () => startedCase(b)],
    ['no model', () => noModelCase(b)],
    ['a pass after a line of prose', () => proseCase(b)],
    ...(['fine', 'cut', 'large'] as const).map((what) => badAnswerCase(b, what)),
    ['an answer over 4 MiB', () => hugeCase(b)],
    simple(b, 'error', 'Not logged in', told),
    ...[...program.exits, 3].map((code) => simple(b, `exit-${code}`, `ended with ${code}`, told)),
    simple(b, 'silent-exit', `${program.name} exited with 1`, `ask the user to start ${program.name} by hand, since it ended with 1 and said nothing`),
    // The fake prints the first 10 characters of its answer and then kills itself.
    simple(b, 'killed', '{"verdict"', told),
    ['an exit before it reads its input, with a large prompt', () => expiredCase(b)],
    ['a child that leaves the group and lets go of the output', () => escapeCase(b)],
    ['no temporary folder', () => noTempCase(b)],
    ['doctor', () => doctorCase(b)],
    ['not on PATH', () => notOnPathCase(b)],
  ];
  if (program.lists) cases.push(['the MCP servers it would start are switched off, listed once a run', () => mcpOffCase(b)], ['a list that fails', () => listFailsCase(b)]);
  cases.push(['a key the program prints is written as [key]', () => keyCase(b)]);
  if (program.lists) cases.push(['the list and the first call share one timeout', () => sharedTimeoutCase(b)]);
  if (program.name === 'codex') cases.push(['a server codex cannot switch off for one call', () => oddServerCase(b)]);
  return cases;
}
