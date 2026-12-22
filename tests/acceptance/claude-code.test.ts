import { test } from 'node:test';
import { fakeWrites, platformSkip } from '../harness/tool.ts';
import { CLAUDE_TIMEOUT_RUN_MS, FAKE_STARTED_MS, KILLED_GRACE_MS, LEFTOVER_GRACE_MS, WINDOWS_KILLED_GRACE_MS } from '../numbers.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitAlone } from './fake-reviewer.ts';
import { alive, F, F_PATH, lawcheckAt, PROMPT_F, run, SECOND, startLawcheck, withCopy, withR, write } from './helpers.ts';
import type { Copy } from './helpers.ts';
import { CLAUDE_ARGS, CLAUDE_CONFIG, UNREACHABLE, claudeEnv, config, errorLine, waitFor } from './reviewer-bench.ts';

function record(dir: string) {
  return JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')) as { at: number; args: string[]; cwd: string; listing: string[]; stdin: string; pid: number; child?: number };
}

test('test 66: claude-code', async () => {
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: claudeEnv(dir, 'answer') });
    assert.equal(result.stdout, SECOND);
    assert.equal(result.code, 1);
    const seen = record(dir);
    assert.deepEqual(seen.args, CLAUDE_ARGS);
    assert.equal(seen.stdin, PROMPT_F);
    assert.deepEqual(seen.listing, []);
    assert.ok(!existsSync(seen.cwd), seen.cwd);
  }, config(CLAUDE_CONFIG));
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: claudeEnv(dir, 'answer') });
    assert.equal(result.code, 1, result.stdout);
    assert.deepEqual(record(dir).args, CLAUDE_ARGS.filter((arg) => arg !== '--model' && arg !== 'test-model'));
  }, config('reviewer:\n  provider: claude-code\n'));
  const failing: [string, string][] = [
    ['error', 'Not logged in'],
    ['boom', 'boom'],
  ];
  for (const [mode, text] of failing) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const result = await run(r, null, ['--review', '--base', 'main'], { env: claudeEnv(dir, mode) });
      assert.equal(result.code, 2);
      assert.ok(errorLine(result.stdout, UNREACHABLE)?.includes(text), `${mode}: ${result.stdout}`);
    }, config(CLAUDE_CONFIG));
  }
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: claudeEnv(dir, 'raw') });
    assert.equal(result.stdout, SECOND);
    assert.equal(result.code, 1);
  }, config(CLAUDE_CONFIG));
  await withR(async (r, dir) => {
    write(r, 'src/core/big.ts', '// filler\n'.repeat(7000));
    const result = await run(r, null, ['--review', '--base', 'main'], { env: claudeEnv(dir, 'expired') });
    assert.equal(result.code, 2);
    assert.ok(errorLine(result.stdout, 'src/core/big.ts  error[reviewer-unreachable]  ')?.includes('expired'), result.stdout);
    assert.ok(!result.stdout.includes('error[internal]'), result.stdout);
  }, config(CLAUDE_CONFIG + '  max_chars: 120000\n'));
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const result = await run(r, null, ['--review', '--base', 'main'], { env: { PATH: gitAlone(dir) } });
    assert.ok(result.stdout.split('\n').includes('error[reviewer-unreachable]  claude-code cannot be called: the program claude is not on PATH'), result.stdout);
    assert.equal(result.code, 2);
  }, config(CLAUDE_CONFIG));
});

function survivors(seen: { pid: number; child?: number }): string {
  const left = `claude ${alive(seen.pid) ? 'alive' : 'gone'}, its child ${alive(seen.child!) ? 'alive' : 'gone'}`;
  if (process.platform !== 'win32') return left;
  const list = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'node.exe','cmd.exe','taskkill.exe' } | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)\" }"], { encoding: 'utf8' });
  return `${left}\n${list.stdout}`;
}

const FAKE_START_TIMEOUTS_S = [1, 3, 6];

test('test 67: claude-code past its timeout, and the tool killed', async () => {
  const killedGrace = process.platform === 'win32' ? WINDOWS_KILLED_GRACE_MS : KILLED_GRACE_MS;
  // The deadline of a call runs while the program starts, and the fake writes its record only once it runs: on a slow Windows runner a deadline of 1 second falls first, the tool times out as it should, and there is no record to read. Only a record proves the kill, so a run without one is tried again with a longer deadline, and a test that never gets one says what each run saw.
  const unstarted: string[] = [];
  let killed = false;
  for (const timeout of FAKE_START_TIMEOUTS_S) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const result = await run(r, null, ['--review', '--base', 'main'], { env: claudeEnv(dir, 'sleep') });
      assert.equal(result.code, 2);
      assert.ok(errorLine(result.stdout, UNREACHABLE), result.stdout);
      assert.ok(result.ms < CLAUDE_TIMEOUT_RUN_MS, `${result.ms} ms`);
      if (!existsSync(join(dir, 'record.json'))) {
        unstarted.push(`timeout ${timeout} s, ${result.ms} ms: ${result.stdout.trim()}; the folder holds ${readdirSync(dir).join(', ')}`);
        return;
      }
      const seen = record(dir);
      assert.ok(await waitFor(() => !alive(seen.pid), LEFTOVER_GRACE_MS), 'the fake claude is alive');
      assert.ok(await waitFor(() => !alive(seen.child!), LEFTOVER_GRACE_MS), 'its child is alive');
      killed = true;
    }, config(CLAUDE_CONFIG + `  timeout: ${timeout}\n`));
    if (killed) break;
  }
  assert.ok(killed, `the fake claude wrote no record before the deadline in any run, so no kill could be seen:\n${unstarted.join('\n')}`);
  await withR(async (r, dir) => {
    write(r, F_PATH, F);
    const child = startLawcheck(r, ['check', '--review', '--base', 'main'], { env: claudeEnv(dir, 'sleep') });
    try {
      assert.ok(await waitFor(() => existsSync(join(dir, 'record.json')), FAKE_STARTED_MS), 'the fake claude started');
      const seen = record(dir);
      child.kill('SIGKILL');
      const killedAt = Date.now();
      assert.ok(await waitFor(() => !alive(seen.pid) && !alive(seen.child!), killedGrace), `both are gone: ${survivors(seen)}`);
      assert.ok(Date.now() - killedAt <= killedGrace);
      assert.ok(await waitFor(() => !existsSync(seen.cwd), killedGrace), `${seen.cwd} is left`);
      assert.equal((await child.ended).signal, 'SIGKILL');
    } finally {
      child.kill('SIGKILL');
    }
  }, config(CLAUDE_CONFIG));
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      // A signal that the tool can catch ends it as stopped, exit 2 (docs/codes.md).
      const child = startLawcheck(r, ['check', '--review', '--base', 'main'], { env: claudeEnv(dir, 'sleep'), internal: true });
      try {
        assert.ok(await waitFor(() => existsSync(join(dir, 'record.json')), FAKE_STARTED_MS), 'the fake claude started');
        const seen = record(dir);
        child.kill(signal);
        const { code } = await child.ended;
        if (platformSkip('exit 2 after SIGTERM and SIGINT') === null) assert.equal(code, 2, signal);
        assert.ok(await waitFor(() => !alive(seen.pid) && !alive(seen.child!), killedGrace), `${signal}: both are gone`);
        assert.ok(await waitFor(() => !existsSync(seen.cwd), killedGrace), `${signal}: ${seen.cwd} is left`);
      } finally {
        child.kill('SIGKILL');
      }
    }, config(CLAUDE_CONFIG));
  }
});

// In this copy of the tool the guard writes each line the tool sends it, with the time it came, and lists nothing, and the tool starts the guard's list on every system: what the tool tells the guard on Windows shows everywhere, and a wait for the guard's list never ends by itself.
function silentGuard(copy: Copy, told: string): void {
  const rules = join(copy.dir, 'dist', 'adapters', 'processes', 'lifetime.js');
  const sound = readFileSync(rules, 'utf8');
  const windowsOnly = "if (process.platform !== 'win32' || this.listing || !existsSync(tmpdir()))";
  assert.ok(sound.includes(windowsOnly));
  writeFileSync(rules, sound.replace(windowsOnly, 'if (this.listing || !existsSync(tmpdir()))'));
  writeFileSync(
    join(copy.dir, 'dist', 'guard', 'guard.js'),
    `import { appendFileSync } from 'node:fs';\nlet pending = '';\nprocess.stdin.setEncoding('utf8');\nprocess.stdin.on('data', (chunk) => {\n  pending += chunk;\n  for (let end = pending.indexOf('\\n'); end >= 0; end = pending.indexOf('\\n')) {\n    appendFileSync(${JSON.stringify(told)}, Date.now() + ' ' + pending.slice(0, end) + '\\n');\n    pending = pending.slice(end + 1);\n  }\n});\n`,
  );
}

function toldToList(told: string): number | null {
  if (!existsSync(told)) return null;
  const line = readFileSync(told, 'utf8').split('\n').find((said) => said.endsWith(' +w'));
  return line === undefined ? null : Number(line.split(' ')[0]);
}

test('R-74: doctor tells the guard to start no list of processes, and a review tells it before its call', async () => {
  await withCopy(async (copy) => {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const told = join(dir, 'told.txt');
      fakeWrites(dir, ['told.txt']);
      silentGuard(copy, told);
      const env = claudeEnv(dir, 'answer');
      const doctor = await lawcheckAt(copy.cli, r, ['doctor', '--base', 'main'], { env });
      assert.match(doctor.stdout, /claude-code can be called/);
      assert.equal(toldToList(told), null, existsSync(told) ? readFileSync(told, 'utf8') : '');
      const review = await lawcheckAt(copy.cli, r, ['check', '--review', '--base', 'main'], { env });
      assert.equal(review.stdout, SECOND);
      const asked = toldToList(told);
      assert.notEqual(asked, null);
      assert.ok(asked! <= record(dir).at, `the tool told the guard at ${asked}, after claude started at ${record(dir).at}`);
    }, config(CLAUDE_CONFIG));
  });
});

// Longer than a start of the fake claude through cmd.exe on a loaded Windows runner, and shorter than the 10 seconds the tool waited for the guard's list before df614fb.
const UNLISTED_TIMEOUT_S = 8;

// The timeout above counts from the call, so a wait before it shows only in the time from the tool's telling to the fake's start, which takes some hundreds of milliseconds.
const UNLISTED_START_MS = 3_000;

test('R-69: a call of a program reviewer waits for no list of the guard: with a guard that never lists, the program starts and answers within reviewer.timeout of the tool telling the guard to list', async () => {
  await withCopy(async (copy) => {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const told = join(dir, 'told.txt');
      fakeWrites(dir, ['told.txt']);
      silentGuard(copy, told);
      const review = await lawcheckAt(copy.cli, r, ['check', '--review', '--base', 'main'], { env: claudeEnv(dir, 'answer') });
      assert.equal(review.stdout, SECOND);
      assert.equal(review.code, 1);
      const asked = toldToList(told);
      assert.notEqual(asked, null);
      const waited = record(dir).at - asked!;
      assert.ok(waited < UNLISTED_START_MS, `claude started ${waited} ms after the tool told the guard to list`);
    }, config(CLAUDE_CONFIG + `  timeout: ${UNLISTED_TIMEOUT_S}\n`));
  });
});
