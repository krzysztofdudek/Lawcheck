import { test } from 'node:test';
import { platformSkip } from '../harness/tool.ts';
import { LEFTOVER_GRACE_MS } from '../numbers.ts';
import { ticksAt } from '../../dist/adapters/processes/process-table.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { alive, F, F_PATH, lawcheckAt, SECOND, withCopy, withR, write } from './helpers.ts';
import type { Copy } from './helpers.ts';
import { CLAUDE_CONFIG, GUARD_ENDS_MS, HOLDER, LEAVE, claudeEnv, config, killGroup, startScript, waitFor } from './reviewer-bench.ts';

// The tool's side of a program call, without the call: it starts the guard and its list as before a call, then tells the guard of each program it is given, with the time that program was started.
const TOOL = "import { lifetime } from './dist/thread.js';\nlifetime.startListing();\nprocess.stdout.write('ready\\n');\nlet pending = '';\nprocess.stdin.setEncoding('utf8').on('data', (chunk) => {\n  pending += chunk;\n  for (let end = pending.indexOf('\\n'); end >= 0; end = pending.indexOf('\\n')) {\n    const [pid, started] = pending.slice(0, end).split(' ').map(Number);\n    pending = pending.slice(end + 1);\n    lifetime.watchGroup(pid, started);\n    process.stdout.write('told\\n');\n  }\n});\n";

test('test 1045: on Windows the guard of a tool killed before its first list of processes ends what a program left, and leaves alive the child that an older holder of the program\'s id made after the guard started', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withCopy(async (copy) => {
    const guardFile = join(copy.dir, 'dist', 'guard', 'guard.js');
    const earlier = 'const before = lists.latest;';
    const sound = readFileSync(guardFile, 'utf8');
    assert.ok(sound.includes(earlier), 'the guard has no earlier list for this test to empty');
    // The tool is killed before the guard's first list, so the guard has no earlier list.
    writeFileSync(guardFile, sound.replace(earlier, "const before = '';"));
    writeFileSync(join(copy.dir, 'tool.mjs'), TOOL);
    const left: number[] = [];
    const tool = spawn(process.execPath, [join(copy.dir, 'tool.mjs')], { cwd: copy.dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    try {
      const said: string[] = [];
      tool.stdout!.setEncoding('utf8').on('data', (chunk: string) => said.push(...chunk.split('\n').filter(Boolean)));
      assert.ok(await waitFor(() => said.includes('ready'), GUARD_ENDS_MS), 'the tool did not start its guard');
      // older held an id after the guard started, left a child below it and ended; the program the tool started next took that id.
      const older = await startScript(copy.dir, 'older.mjs', LEAVE, true);
      left.push(older.child);
      const started = Date.now();
      const program = await startScript(copy.dir, 'program.mjs', LEAVE, true);
      left.push(program.child);
      tool.stdin!.write(`${older.pid} ${started}\n${program.pid} ${started}\n`);
      assert.ok(await waitFor(() => said.filter((line) => line === 'told').length === 2, GUARD_ENDS_MS), 'the tool did not tell its guard');
      tool.kill('SIGKILL');
      assert.ok(await waitFor(() => !alive(program.child), GUARD_ENDS_MS), 'the child the program left is alive');
      assert.ok(!(await waitFor(() => !alive(older.child), LEFTOVER_GRACE_MS)), 'the child an older holder of the program\'s id made after the guard started was ended');
    } finally {
      tool.kill('SIGKILL');
      for (const pid of left) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Already ended.
        }
      }
    }
  });
});

test('test 1046: on Windows a program call that ends normally ends nothing by the program\'s id once the program has ended, so a process given that id is left alive with its child', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withCopy(async (copy) => {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const stranger = await startScript(copy.dir, 'holder.mjs', HOLDER, false);
      try {
        const rules = join(copy.dir, 'dist', 'adapters', 'processes', 'end-program.js');
        const tree = 'export function killTree(env, pid, signal, orphans = false) {';
        const sound = readFileSync(rules, 'utf8');
        assert.ok(sound.includes(tree), 'end-program.js has no killTree for this test to point at the stranger');
        // Once a process has ended, its id is the stranger's, as when Windows has given it to a new process.
        writeFileSync(rules, sound.replace(tree, `${tree}\n  try {\n    process.kill(pid, 0);\n  } catch {\n    pid = ${stranger.pid};\n  }`));
        const result = await lawcheckAt(copy.cli, r, ['check', '--review', '--base', 'main'], { env: claudeEnv(dir, 'answer') });
        assert.equal(result.stdout, SECOND);
        assert.equal(result.code, 1);
        assert.ok(alive(stranger.pid), 'the process given the program\'s id was ended');
        assert.ok(alive(stranger.child), 'the child of the process given the program\'s id was ended');
      } finally {
        for (const pid of [stranger.pid, stranger.child]) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // Already ended.
          }
        }
      }
    }, config(CLAUDE_CONFIG));
  });
});

// Windows gives the id of a process that has ended to a new one only by chance, so the list of processes the guard reads is planted instead: it shows the parent of each process named in the file as the id written beside it, as when the program took the id of a parent that had ended.
function plantedTable(planted: string): string {
  return `$planted = @{}; if (Test-Path -LiteralPath '${planted}') { Get-Content -LiteralPath '${planted}' | ForEach-Object { $pair = $_ -split ' '; $planted[$pair[0]] = $pair[1] } }; Get-CimInstance Win32_Process | ForEach-Object { $parent = $_.ParentProcessId; if ($planted.ContainsKey("$($_.ProcessId)")) { $parent = $planted["$($_.ProcessId)"] }; "$($_.ProcessId) $parent $($_.CreationDate.ToUniversalTime().Ticks)" }`;
}

test('test 1048: on Windows the guard of a killed tool ends what a program left, and leaves alive the child an earlier holder of the program\'s id made before the program, whether its list of processes comes in time or not', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  for (const late of [false, true]) {
    await withCopy(async (copy) => {
      const guardFile = join(copy.dir, 'dist', 'guard', 'guard.js');
      const listsFile = join(copy.dir, 'dist', 'adapters', 'processes', 'process-lists.js');
      const programsFile = join(copy.dir, 'dist', 'adapters', 'processes', 'process-table.js');
      const waited = /listSince\(learned, \w+\)/;
      const table = /export const PROCESS_TABLE = .*;\n/;
      const sound = readFileSync(listsFile, 'utf8');
      const programs = readFileSync(programsFile, 'utf8');
      assert.ok(waited.test(sound), 'the guard has no listSince(learned, …) for this test to cut short');
      assert.ok(table.test(programs), 'process-table.js has no PROCESS_TABLE for this test to plant an id in');
      const planted = join(copy.dir, 'planted.txt');
      writeFileSync(programsFile, programs.replace(table, () => `export const PROCESS_TABLE = ${JSON.stringify(plantedTable(planted))};\n`));
      if (late) writeFileSync(listsFile, sound.replace(waited, 'listSince(learned, 0)'));
      const left: number[] = [];
      const guard = spawn(process.execPath, [guardFile], { cwd: dirname(guardFile), stdio: ['pipe', 'ignore', 'ignore'], detached: true });
      let exited = false;
      guard.on('exit', () => (exited = true));
      try {
        // The tool is about to call a program, so the guard starts its list.
        guard.stdin!.write('+w\n');
        // older held an id after the guard started, made a child and ended; the program the tool started next took that id, and ended with the tool, leaving its own child.
        const older = await startScript(copy.dir, 'older.mjs', LEAVE, true);
        left.push(older.child);
        const started = Date.now();
        const program = await startScript(copy.dir, 'program.mjs', LEAVE, true);
        left.push(program.child);
        writeFileSync(planted, `${older.child} ${program.pid}\n`);
        guard.stdin!.end(`+g${program.pid} ${started}\n`);
        assert.ok(await waitFor(() => exited, GUARD_ENDS_MS), `late ${late}: the guard is still running`);
        assert.ok(await waitFor(() => !alive(program.child), LEFTOVER_GRACE_MS), `late ${late}: the child the program left is alive`);
        assert.ok(alive(older.child), `late ${late}: the child an earlier holder of the program's id made before the program was ended`);
      } finally {
        if (!exited) {
          killGroup(guard.pid!, 'SIGKILL');
          await waitFor(() => exited, LEFTOVER_GRACE_MS);
        }
        for (const pid of left) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // Already ended.
          }
        }
      }
    });
  }
});

test('test 1120: on Windows the guard that finds the tool gone before it reads the tool\'s last line, about a program the tool had just started, still ends what that program left', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withCopy(async (copy) => {
    const guardFile = join(copy.dir, 'dist', 'guard', 'guard.js');
    const poll = 'setInterval(() => {';
    const sound = readFileSync(guardFile, 'utf8');
    assert.ok(sound.includes(poll) && sound.includes('process.kill(tool, 0)'), 'the guard has no poll of the tool for this test to hold');
    const looking = join(copy.dir, 'looking');
    // The guard's first look at the tool lasts until the tool has died, so the line the tool wrote in the meantime still waits unread in the guard's input when the guard finds the tool gone.
    const hold = `\nif (!globalThis.lookedOnce) { globalThis.lookedOnce = true; markLooking(${JSON.stringify(looking)}, String(process.pid)); const until = Date.now() + ${GUARD_ENDS_MS}; while (Date.now() < until) { try { process.kill(tool, 0); } catch { break; } } }`;
    writeFileSync(guardFile, `import { writeFileSync as markLooking } from 'node:fs';\n${sound.replace(poll, `${poll}${hold}`)}`);
    writeFileSync(join(copy.dir, 'tool.mjs'), TOOL);
    const left: number[] = [];
    const tool = spawn(process.execPath, [join(copy.dir, 'tool.mjs')], { cwd: copy.dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    try {
      const said: string[] = [];
      tool.stdout!.setEncoding('utf8').on('data', (chunk: string) => said.push(...chunk.split('\n').filter(Boolean)));
      assert.ok(await waitFor(() => said.includes('ready'), GUARD_ENDS_MS), 'the tool did not start its guard');
      assert.ok(await waitFor(() => existsSync(looking) && readFileSync(looking, 'utf8') !== '', GUARD_ENDS_MS), 'the guard did not look at the tool');
      left.push(Number(readFileSync(looking, 'utf8')));
      const started = Date.now();
      const program = await startScript(copy.dir, 'program.mjs', LEAVE, true);
      left.push(program.child);
      tool.stdin!.write(`${program.pid} ${started}\n`);
      assert.ok(await waitFor(() => said.includes('told'), GUARD_ENDS_MS), 'the tool did not tell its guard');
      tool.kill('SIGKILL');
      assert.ok(await waitFor(() => !alive(program.child), GUARD_ENDS_MS), 'the child the program left is alive');
    } finally {
      tool.kill('SIGKILL');
      for (const pid of left) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Already ended.
        }
      }
    }
  });
});

// The list of processes the guard reads shows each process named in the file with the id and the parent written beside it, as when a process took the id of a program that had ended; each list leaves a file of its own in the folder once its rows are out, named by how many processes it rewrote.
function rewrittenTable(planted: string, lists: string): string {
  return `$planted = @{}; if (Test-Path -LiteralPath '${planted}') { Get-Content -LiteralPath '${planted}' | ForEach-Object { $row = $_ -split ' '; $planted[$row[0]] = $row } }; Get-CimInstance Win32_Process | ForEach-Object { $id = "$($_.ProcessId)"; $parent = $_.ParentProcessId; if ($planted.ContainsKey($id)) { $parent = $planted[$id][2]; $id = $planted[$id][1] }; "$id $parent $($_.CreationDate.ToUniversalTime().Ticks)" }; Set-Content -LiteralPath (Join-Path '${lists}' ("$($planted.Count) " + [DateTime]::UtcNow.Ticks)) -Value ''`;
}

// The guard's input stays open when the tool is killed, as it did while claude ran, and its wait for that input lasts until the test has seen it read a list that shows the stranger.
function heldGuard(copy: Copy): { planted: string; lists: string; ran: string; gone: string; go: string } {
  const guardFile = join(copy.dir, 'dist', 'guard', 'guard.js');
  const programsFile = join(copy.dir, 'dist', 'adapters', 'processes', 'process-table.js');
  const closed = 'process.stdin.on(\'close\', endAll);';
  const found = 'clearInterval(poll);';
  const wait = 'setTimeout(endAll, INPUT_MS);';
  const table = /export const PROCESS_TABLE = .*;\n/;
  const sound = readFileSync(guardFile, 'utf8');
  const programs = readFileSync(programsFile, 'utf8');
  assert.ok(sound.includes(closed) && sound.includes(found) && sound.includes(wait), 'the guard has no end on a closed input, or no wait after it finds the tool gone, for this test to hold');
  assert.ok(table.test(programs), 'process-table.js has no PROCESS_TABLE for this test to plant an id in');
  const planted = join(copy.dir, 'planted.txt');
  const lists = join(copy.dir, 'lists');
  mkdirSync(lists);
  const ran = join(copy.dir, 'guard pid');
  const gone = join(copy.dir, 'gone');
  const go = join(copy.dir, 'go');
  writeFileSync(programsFile, programs.replace(table, () => `export const PROCESS_TABLE = ${JSON.stringify(rewrittenTable(planted, lists))};\n`));
  const held = sound.replace(closed, '').replace(found, () => `${found} mark(${JSON.stringify(gone)}, '');`).replace(wait, () => `const waiting = setInterval(() => { if (told(${JSON.stringify(go)})) { clearInterval(waiting); endAll(); } }, 50);`);
  writeFileSync(guardFile, `import { existsSync as told, writeFileSync as mark } from 'node:fs';\nmark(${JSON.stringify(ran)}, String(process.pid));\n${held}`);
  writeFileSync(join(copy.dir, 'tool.mjs'), TOOL);
  return { planted, lists, ran, gone, go };
}

async function waitedRead(copy: Copy, again: boolean): Promise<void> {
  const { planted, lists, ran, gone, go } = heldGuard(copy);
  const left: number[] = [];
  let guard = 0;
  const tool = spawn(process.execPath, [join(copy.dir, 'tool.mjs')], { cwd: copy.dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  try {
    const said: string[] = [];
    tool.stdout!.setEncoding('utf8').on('data', (chunk: string) => said.push(...chunk.split('\n').filter(Boolean)));
    assert.ok(await waitFor(() => said.includes('ready'), GUARD_ENDS_MS), `again ${again}: the tool did not start its guard`);
    assert.ok(await waitFor(() => existsSync(ran) && readFileSync(ran, 'utf8') !== '', GUARD_ENDS_MS), `again ${again}: the guard did not start`);
    guard = Number(readFileSync(ran, 'utf8'));
    const started = Date.now();
    const program = await startScript(copy.dir, 'program.mjs', LEAVE, true);
    left.push(program.child);
    tool.stdin!.write(`${program.pid} ${started}\n`);
    assert.ok(await waitFor(() => said.includes('told'), GUARD_ENDS_MS), `again ${again}: the tool did not tell its guard`);
    tool.kill('SIGKILL');
    assert.ok(await waitFor(() => existsSync(gone), GUARD_ENDS_MS), `again ${again}: the guard did not find the tool gone`);
    // Windows gave the program's id to stranger after the guard found the tool gone, and stranger made a child. With again, stranger then ended and Windows gave the id once more, to a process made after that child.
    const stranger = await startScript(copy.dir, 'stranger.mjs', again ? LEAVE : HOLDER, again);
    const holder = again ? await startScript(copy.dir, 'again.mjs', HOLDER, false) : stranger;
    left.push(stranger.child, holder.pid, holder.child);
    writeFileSync(`${planted}.part`, `${holder.pid} ${program.pid} ${process.pid}\n${stranger.child} ${stranger.child} ${program.pid}\n`);
    renameSync(`${planted}.part`, planted);
    // A second list that shows stranger begins after the first one was printed, so the guard has read a list that shows it.
    const showing = () => readdirSync(lists).filter((name) => name.startsWith('2 ')).length;
    assert.ok(await waitFor(() => showing() >= 2, GUARD_ENDS_MS), `again ${again}: ${readdirSync(lists).length === 0 ? 'the guard took no list of processes' : 'no list of the guard showed the stranger'}`);
    writeFileSync(go, '');
    assert.ok(await waitFor(() => !alive(guard), GUARD_ENDS_MS), `again ${again}: the guard is still running`);
    assert.ok(!(await waitFor(() => !alive(stranger.child), LEFTOVER_GRACE_MS)), `again ${again}: the child of the process that took the program's id after the guard found the tool gone was ended`);
    assert.ok(await waitFor(() => !alive(program.child), LEFTOVER_GRACE_MS), `again ${again}: the child the program left is alive`);
  } finally {
    tool.kill('SIGKILL');
    if (guard !== 0 && alive(guard)) killGroup(guard, 'SIGKILL');
    for (const pid of left) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Already ended.
      }
    }
  }
}

test('test 1121: on Windows the guard that waits to read the tool\'s last line ends what a program left from the list it held when it found the tool gone, and leaves alive the child of a process that took the program\'s id during that wait', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  for (const again of [false, true]) await withCopy((copy) => waitedRead(copy, again));
});

// A process group of its own: the program and the child it made, which stays in the program's group.
async function startGroup(dir: string, name: string, text: string): Promise<{ pid: number; child: number }> {
  writeFileSync(join(dir, name), text);
  const leader = spawn(process.execPath, [join(dir, name)], { stdio: ['ignore', 'pipe', 'ignore'], detached: true, windowsHide: true });
  leader.unref();
  const child = await new Promise<number>((done) => leader.stdout!.setEncoding('utf8').once('data', (line: string) => done(Number(line.trim()))));
  (leader.stdout as unknown as { unref(): void }).unref();
  return { pid: leader.pid!, child };
}

test('test 1049: a program call that ends normally ends its process group no later than when the tool sees the program end, so a group given the number after that is left alive', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withCopy(async (copy) => {
    await withR(async (r, dir) => {
      write(r, F_PATH, F);
      const stranger = await startGroup(copy.dir, 'holder.mjs', HOLDER);
      try {
        const rules = join(copy.dir, 'dist', 'adapters', 'processes', 'end-program.js');
        const group = /\n\s*try \{\n\s*process\.kill\(-pid, signal\);/;
        const sound = readFileSync(rules, 'utf8');
        assert.ok(group.test(sound), 'end-program.js has no kill of a process group for this test to point at the stranger');
        // The system gives a group's number to a new process only once no process of the group is left, and at the earliest some time after: the first look that finds the group empty is the moment the tool sees the program end, and from then on the number is the stranger's group.
        writeFileSync(rules, sound.replace(group, (kill) => `\nif (globalThis.emptied?.has(pid)) pid = ${stranger.pid};\nelse {\n  try {\n    process.kill(-pid, 0);\n  } catch {\n    (globalThis.emptied ??= new Set()).add(pid);\n  }\n}${kill}`));
        const result = await lawcheckAt(copy.cli, r, ['check', '--review', '--base', 'main'], { env: claudeEnv(dir, 'answer') });
        assert.equal(result.stdout, SECOND);
        assert.equal(result.code, 1);
        assert.ok(alive(stranger.pid), 'the group given the program\'s number was ended');
        assert.ok(alive(stranger.child), 'the child in the group given the program\'s number was ended');
      } finally {
        for (const pid of [stranger.pid, stranger.child]) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // Already ended.
          }
        }
      }
    }, config(CLAUDE_CONFIG));
  });
});

// The tool's side of two program calls that got the same id: the earlier call's program has ended, the later call's program runs, and the earlier call is released after the later call was told to the guard.
const TWICE = "import { lifetime } from './dist/thread.js';\nlifetime.startListing();\nprocess.stdout.write('ready\\n');\nlet pending = '';\nprocess.stdin.setEncoding('utf8').on('data', (chunk) => {\n  pending += chunk;\n  for (let end = pending.indexOf('\\n'); end >= 0; end = pending.indexOf('\\n')) {\n    const [pid, started] = pending.slice(0, end).split(' ').map(Number);\n    pending = pending.slice(end + 1);\n    lifetime.watchGroup(pid, started - 1, () => false);\n    lifetime.watchGroup(pid, started);\n    lifetime.releaseGroup(pid, false, started - 1);\n    process.stdout.write('told\\n');\n  }\n});\n";

// The list of processes the guard reads, which leaves a file in the folder for each list that shows the process whose id the file names, holding that process's row, once the list's rows are out.
function markedTable(watched: string, lists: string): string {
  return `$rows = @(Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToUniversalTime().Ticks)" }); $rows; if (Test-Path -LiteralPath '${watched}') { $id = "$(Get-Content -LiteralPath '${watched}') "; $row = $rows | Where-Object { $_.StartsWith($id) } | Select-Object -First 1; if ($row) { Set-Content -LiteralPath (Join-Path '${lists}' ([DateTime]::UtcNow.Ticks)) -Value $row } }`;
}

test('test 1050: two program calls that get the same id each keep their own entry in the guard: the release of the earlier one neither ends the later one\'s program nor takes it from the guard of a killed tool', async () => {
  await withCopy(async (copy) => {
    const programsFile = join(copy.dir, 'dist', 'adapters', 'processes', 'process-table.js');
    const table = /export const PROCESS_TABLE = .*;\n/;
    const programs = readFileSync(programsFile, 'utf8');
    assert.ok(table.test(programs), 'process-table.js has no PROCESS_TABLE for this test to mark the lists of');
    const watched = join(copy.dir, 'watched');
    const lists = join(copy.dir, 'lists');
    mkdirSync(lists);
    writeFileSync(programsFile, programs.replace(table, () => `export const PROCESS_TABLE = ${JSON.stringify(markedTable(watched, lists))};\n`));
    writeFileSync(join(copy.dir, 'tool.mjs'), TWICE);
    const left: number[] = [];
    const tool = spawn(process.execPath, [join(copy.dir, 'tool.mjs')], { cwd: copy.dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    try {
      const said: string[] = [];
      tool.stdout!.setEncoding('utf8').on('data', (chunk: string) => said.push(...chunk.split('\n').filter(Boolean)));
      assert.ok(await waitFor(() => said.includes('ready'), GUARD_ENDS_MS), 'the tool did not start its guard');
      const started = Date.now();
      const program = await startGroup(copy.dir, 'program.mjs', HOLDER);
      left.push(program.pid, program.child);
      writeFileSync(`${watched}.part`, String(program.pid));
      renameSync(`${watched}.part`, watched);
      tool.stdin!.write(`${program.pid} ${started}\n`);
      assert.ok(await waitFor(() => said.includes('told'), GUARD_ENDS_MS), 'the tool did not tell its guard');
      assert.ok(!(await waitFor(() => !alive(program.pid) || !alive(program.child), LEFTOVER_GRACE_MS)), 'the release of the earlier call ended the later call\'s program');
      // On Windows the guard ends a root that outlives the tool only when a list it read before it learned of the kill shows the root (decision 205), and its first list can come seconds after it starts. A second list that shows the program begins after the first one was printed, so the guard has read a list that shows it.
      const shown = () => readdirSync(lists).sort();
      const seen = () => (shown().length === 0 ? 'no list of the guard showed it' : `the guard's list showed it as ${readFileSync(join(lists, shown()[0]!), 'utf8').trim()} (id, parent, made in ticks), and the tool gave ${ticksAt(started)}`);
      if (process.platform === 'win32') assert.ok(await waitFor(() => shown().length >= 2, GUARD_ENDS_MS), `the guard read no list that shows the later call's program before the kill: ${seen()}`);
      tool.kill('SIGKILL');
      assert.ok(await waitFor(() => !alive(program.pid), GUARD_ENDS_MS), `the guard of the killed tool left the later call's program alive${process.platform === 'win32' ? `: ${seen()}` : ''}`);
      assert.ok(await waitFor(() => !alive(program.child), GUARD_ENDS_MS), 'the guard of the killed tool left the later call\'s child alive');
    } finally {
      tool.kill('SIGKILL');
      for (const pid of left) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Already ended.
        }
      }
    }
  });
});
