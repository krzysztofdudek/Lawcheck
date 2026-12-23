import { test } from 'node:test';
import { platformSkip } from '../harness/tool.ts';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { askMainThread } from '../../dist/adapters/git/channel.js';
import * as ends from '../../dist/adapters/processes/end-program.js';
import { findProgram } from '../../dist/adapters/processes/find-program.js';
import * as tables from '../../dist/adapters/processes/process-table.js';
import { Runs, runAndWait } from '../../dist/adapters/processes/run-program.js';
import { startProgram } from '../../dist/adapters/processes/start-program.js';
import { withScene } from './guard-scene.ts';
import { looked } from '../harness/time.ts';
import { wokenEarly } from '../harness/wakes.ts';

const { createdIn, descendantsIn, ticksAt } = tables;
type Listed = { pids: number[]; floor?: string; since?: Map<number, string>; gone?: string; ended?: Map<number, string> };
const stillListed: (before: string, after: string, listed: Listed) => number[] = tables.stillListed;
const toEnd: (before: string, after: string, listed: Listed) => number[] = tables.toEnd;
const killTree = (pid: number, signal: NodeJS.Signals, orphans?: boolean): boolean => ends.killTree(process.env, pid, signal, orphans);

function inDir(body: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'lawcheck-programs-')));
  return Promise.resolve(body(dir)).finally(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
}

function executable(path: string, text: string): void {
  writeFileSync(path, text);
  chmodSync(path, 0o755);
}

function argvProgram(dir: string): string {
  const script = join(dir, 'argv.mjs');
  writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  if (process.platform === 'win32') {
    executable(join(dir, 'argv.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
    return join(dir, 'argv.cmd');
  }
  executable(join(dir, 'argv'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  return join(dir, 'argv');
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('reviewer-slice §6: a program is found on PATH, and on Windows by the endings of PATHEXT', async () => {
  await inDir((dir) => {
    executable(join(dir, 'tool'), '#!/bin/sh\n');
    if (platformSkip('the lookup with the rules of Linux') === null) {
      assert.equal(findProgram('tool', { PATH: ['/nonexistent', '', dir].join(':') }, 'linux'), join(dir, 'tool'));
      assert.equal(findProgram('none', { PATH: dir }, 'linux'), null);
    }
    assert.equal(findProgram('tool', { Path: dir, PATHEXT: '.EXE;.CMD' }, 'win32'), null);
    executable(join(dir, 'tool.cmd'), '@echo off\r\n');
    assert.equal(findProgram('tool', { Path: `C:\\nonexistent;${dir}`, PATHEXT: '.EXE;.CMD' }, 'win32'), join(dir, 'tool.cmd'));
    assert.equal(findProgram('tool', { PATH: dir }, 'win32'), join(dir, 'tool.cmd'));
  });
});

test('reviewer-slice §6: every argument and the output pass through a program started as the callers start it, a .cmd file on Windows too', async () => {
  await inDir(async (dir) => {
    argvProgram(dir);
    const program = findProgram('argv', { PATH: dir, PATHEXT: '.CMD' })!;
    const args = ['', 'plain', 'two words', '{"mcpServers":{}}', 'a&b|c<d>e^f', '50% (%PATH%) !x!', 'back\\slash\\', 'quote"inside', './src/core/discount.ts'];
    const child = startProgram(program, args, { cwd: dir, env: process.env, detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout!.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
    const code = await new Promise<number | null>((done) => child.on('close', done));
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(out), args);
  });
});

test('reviewer-slice §6: killTree ends a program and the programs it started', async () => {
  await inDir(async (dir) => {
    const script = join(dir, 'parent.mjs');
    writeFileSync(script, "import { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });\nprocess.stdout.write(String(c.pid) + '\\n');\nsetInterval(() => {}, 1000);\n");
    const parent = startProgram(process.execPath, [script], { cwd: dir, env: process.env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const grandchild = await new Promise<number>((done) => parent.stdout!.setEncoding('utf8').once('data', (line: string) => done(Number(line.trim()))));
    const closed = new Promise((done) => parent.on('close', done));
    assert.equal(killTree(parent.pid!, 'SIGKILL'), true);
    await closed;
    const alive = !(await looked(() => !runs(grandchild), 5_000));
    assert.equal(alive, false);
  });
});

test('reviewer-slice §6: killTree with orphans ends the programs left by a program that has already ended', async () => {
  await inDir(async (dir) => {
    const script = join(dir, 'leave.mjs');
    // Node on Windows ends the programs it started undetached when it exits; cmd.exe does not, which a detached child stands in for here.
    const detached = process.platform === 'win32';
    writeFileSync(script, `import { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: ${detached} });\nc.unref();\nprocess.stdout.write(String(c.pid) + '\\n');\n`);
    const parent = startProgram(process.execPath, [script], { cwd: dir, env: process.env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    parent.stdout!.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
    await new Promise((done) => parent.on('close', done));
    const orphan = Number(out.trim());
    process.kill(orphan, 0);
    killTree(parent.pid!, 'SIGKILL', true);
    const alive = !(await looked(() => !runs(orphan), 5_000));
    if (alive) process.kill(orphan, 'SIGKILL');
    assert.equal(alive, false);
  });
});

test('reviewer-slice §6: the descendants of a process are read from the list of processes, its own id never among them', () => {
  const table = ['10 1 5', '11 10 6', '12 11 7', '13 10 8', '20 1 9', '21 20 10', '30 30 11', ''].join('\r\n');
  assert.deepEqual(descendantsIn(table, 10).sort((a, b) => a - b), [11, 12, 13]);
  assert.deepEqual(descendantsIn(table, 20), [21]);
  assert.deepEqual(descendantsIn(table, 30), []);
  assert.deepEqual(descendantsIn('', 10), []);
});

test('R-34: the time each process was made is read from the list of processes', () => {
  const table = ['10 1 638900000000000001', '11 10 638900000000000002', 'junk', '12 11', ''].join('\r\n');
  assert.deepEqual([...createdIn(table)], [[10, '638900000000000001'], [11, '638900000000000002']]);
});

test('R-34: below a root that ended with the tool, the guard ends what the list made after the end shows, and of the earlier list only what that list still shows', () => {
  const before = ['100 1 500', '101 100 501', '103 100 503', ''].join('\r\n');
  const after = ['101 100 501', '102 101 502', '103 7 903', '104 103 904', '200 1 600', ''].join('\r\n');
  assert.deepEqual(toEnd(before, after, { pids: [100] }).sort((a, b) => a - b), [101, 102]);
  assert.deepEqual(toEnd('', after, { pids: [100] }).sort((a, b) => a - b), [101, 102]);
  assert.deepEqual(toEnd(before, before, { pids: [100] }).sort((a, b) => a - b), [100, 101, 103]);
  assert.deepEqual(toEnd(before, '', { pids: [100] }), []);
});

test('R-34: below each root the guard ends only what the root made, matching the id and the time of making, and not what a process given a dead root\'s id has started', () => {
  const before = ['100 1 500', '101 100 501', '200 1 510', '201 200 511', '400 1 520', ''].join('\r\n');
  const after = ['100 9 900', '300 100 950', '101 100 501', '102 101 520', '201 200 511', '202 201 530', '203 200 540', '205 200 400', '400 1 520', '401 400 560', ''].join('\r\n');
  assert.deepEqual(toEnd(before, after, { pids: [100, 200, 400] }).sort((a, b) => a - b), [101, 102, 201, 202, 203, 400, 401]);
  assert.deepEqual(toEnd(before, after, { pids: [200, 100] }).sort((a, b) => a - b), [101, 102, 201, 202, 203]);
});

test('R-34: the guard kills from its list only a process whose id and time of making a later list still shows', () => {
  const before = ['100 1 500', '101 100 501', '102 101 502', '103 100 503', '200 1 600', ''].join('\r\n');
  const reused = ['101 7 901', '102 101 502', '103 100 503', '200 1 600', ''].join('\r\n');
  assert.deepEqual(stillListed(before, reused, { pids: [100] }).sort((a, b) => a - b), [102, 103]);
  assert.deepEqual(stillListed(before, before, { pids: [100] }).sort((a, b) => a - b), [100, 101, 102, 103]);
  assert.deepEqual(stillListed(before, '', { pids: [100] }), []);
  assert.deepEqual(stillListed(before, reused, { pids: [200] }), [200]);
});

test('R-68: below a root the earlier list does not show, the guard ends what was made after its own start and before the process that now holds the root\'s id, and nothing that process made', () => {
  const after = ['100 9 900', '300 100 950', '101 100 501', '102 101 502', '77 100 300', '50 1 400', ''].join('\r\n');
  assert.deepEqual(toEnd('', after, { pids: [100], floor: '400' }).sort((a, b) => a - b), [101, 102]);
  assert.deepEqual(toEnd(['50 1 400', ''].join('\r\n'), after, { pids: [100], floor: '400' }).sort((a, b) => a - b), [101, 102]);
  assert.deepEqual(toEnd('', ['101 100 501', '77 100 300', ''].join('\r\n'), { pids: [100], floor: '400' }), [101]);
  assert.deepEqual(stillListed(['101 100 501', '77 100 300', ''].join('\r\n'), ['101 100 501', '77 100 300', ''].join('\r\n'), { pids: [100], floor: '400' }), [101]);
});

test('R-64: of the earlier list the guard kills below a root only what was made after the process above it, never the children of an older process that held the root\'s id', () => {
  const before = ['100 1 500', '101 100 501', '102 101 502', '400 100 300', '401 400 310', '103 101 499', ''].join('\r\n');
  assert.deepEqual(stillListed(before, before, { pids: [100] }).sort((a, b) => a - b), [100, 101, 102]);
  assert.deepEqual(toEnd(before, before, { pids: [100] }).sort((a, b) => a - b), [100, 101, 102]);
});

test('test 1047: below a root whose start the tool gave, the guard ends nothing made before that start, and a process an earlier list shows with the root\'s id made before it is an earlier holder of that id', () => {
  const since = new Map([[100, '480']]);
  assert.deepEqual(toEnd('', ['50 1 400', '70 100 460', '101 100 501', ''].join('\r\n'), { pids: [100], floor: '400', since }), [101]);
  const holder = ['100 1 300', '70 100 350', ''].join('\r\n');
  const after = ['70 100 350', '101 100 501', ''].join('\r\n');
  assert.deepEqual(toEnd(holder, after, { pids: [100], floor: '400', since }), [101]);
  assert.deepEqual(stillListed(holder, holder, { pids: [100], floor: '400', since }), []);
  const own = ['100 1 500', '101 100 501', ''].join('\r\n');
  assert.deepEqual(toEnd(own, own, { pids: [100], floor: '400', since }).sort((a, b) => a - b), [100, 101]);
  assert.equal(ticksAt(0), '621355968000000000');
  // new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc).Ticks in .NET.
  assert.equal(ticksAt(Date.UTC(2000, 0, 1)), '630822816000000000');
});

test('test 1121: below a root the list made after the end no longer shows, the guard ends nothing made from the time it learned of the end, whether the root\'s id is free or a later process holds it', () => {
  const before = ['100 1 500', '101 100 501', ''].join('\r\n');
  const free = ['101 100 501', '102 101 650', '300 100 620', ''].join('\r\n');
  const taken = ['101 100 501', '102 101 650', '300 100 620', '100 9 700', ''].join('\r\n');
  assert.deepEqual(toEnd(before, free, { pids: [100], floor: '400', since: new Map(), gone: '600' }).sort((a, b) => a - b), [101, 102]);
  assert.deepEqual(toEnd(before, taken, { pids: [100], floor: '400', since: new Map(), gone: '600' }).sort((a, b) => a - b), [101, 102]);
  assert.deepEqual(toEnd('', taken, { pids: [100], floor: '400', since: new Map([[100, '480']]), gone: '600' }).sort((a, b) => a - b), [101, 102]);
  const running = ['100 1 500', '101 100 501', '300 100 620', ''].join('\r\n');
  assert.deepEqual(toEnd(before, running, { pids: [100], floor: '400', since: new Map(), gone: '600' }).sort((a, b) => a - b), [100, 101, 300]);
});

test('test 1567: a process an earlier list shows with a root\'s id is the root only when it was made before the tool saw the root end, and before the tool was last known to run, and below that id nothing made from then on is the root\'s', () => {
  const since = new Map([[100, '480']]);
  const stranger = ['101 100 501', '100 1 620', '300 100 630', ''].join('\r\n');
  const alone = ['101 100 501', '300 100 630', ''].join('\r\n');
  const ended = new Map([[100, '600']]);
  for (const [says, roots] of [['ended', { ended, gone: '900' }], ['gone', { gone: '600' }]] as const) {
    for (const list of [stranger, alone]) {
      assert.deepEqual(toEnd(list, list, { pids: [100], floor: '400', since, ...roots }), [101], `${says}: ${list}`);
      assert.deepEqual(stillListed(list, list, { pids: [100], floor: '400', since, ...roots }), [101], `${says}: ${list}`);
    }
  }
});

test('test 1568: an earlier list that shows both a root and a child made below its id after the tool was last known to run ends that child only when the later list still shows the root', () => {
  const before = ['100 1 500', '101 100 501', '300 100 630', ''].join('\r\n');
  const roots = { pids: [100], floor: '400', since: new Map([[100, '480']]), gone: '600' };
  assert.deepEqual(toEnd(before, ['101 100 501', '300 100 630', ''].join('\r\n'), roots), [101]);
  assert.deepEqual(toEnd(before, before, roots).sort((a, b) => a - b), [100, 101, 300]);
});

test('test 1569: a process whose time of making the list does not give is not taken for a root\'s', () => {
  const list = ['101 100', '102 100 501', ''].join('\r\n');
  assert.deepEqual(toEnd('', list, { pids: [100], floor: '400', since: new Map([[100, '480']]), gone: '600' }), [102]);
});

const PROGRAM = 4_000_004;
const CHILD = 4_000_008;
const MIDDLE = 4_000_012;
const GRANDCHILD = 4_000_016;
const LATE = 4_000_020;
const STRANGER_CHILD = 4_000_024;
const RUNNER = 4_000_028;
const ELSEWHERE = 4;

test('test 1560: on Windows the guard of a tool killed after a program ended and before its call was over leaves alive the process that took the program\'s id, with its child, and ends what the program left', async () => {
  await withScene(async (scene) => {
    const started = await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    const child = scene.made(CHILD, PROGRAM);
    await scene.lists([program, child]);
    await scene.tool('ended', PROGRAM, started);
    const stranger = scene.made(PROGRAM, ELSEWHERE);
    const its = scene.made(STRANGER_CHILD, PROGRAM);
    await scene.lists([child, stranger, its]);
    await scene.killTool();
    assert.deepEqual(await scene.ended(), [CHILD]);
  });
});

test('test 1561: on Windows the guard of a tool killed after a program ended and before its call was over leaves alive the child of a process that took the program\'s id and ended too', async () => {
  await withScene(async (scene) => {
    const started = await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    const child = scene.made(CHILD, PROGRAM);
    await scene.lists([program, child]);
    await scene.tool('ended', PROGRAM, started);
    const its = scene.made(STRANGER_CHILD, PROGRAM);
    await scene.lists([child, its]);
    await scene.killTool();
    assert.deepEqual(await scene.ended(), [CHILD]);
  });
});

test('test 1562: on Windows the guard that has listed the processes between the tool\'s end and its own next look at the tool leaves alive the process that took a program\'s id in that time, with its child, and ends what the program left', async () => {
  await withScene(async (scene) => {
    await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    const child = scene.made(CHILD, PROGRAM);
    await scene.lists([program, child]);
    scene.holdLooks();
    await scene.killTool();
    const stranger = scene.made(PROGRAM, ELSEWHERE);
    const its = scene.made(STRANGER_CHILD, PROGRAM);
    await scene.lists([child, stranger, its]);
    assert.deepEqual(await scene.ended(), [CHILD]);
  });
});

test('test 1563: on Windows the guard leaves alive the child of a process that took a program\'s id between the tool\'s end and the guard\'s next look at the tool, and ended too', async () => {
  await withScene(async (scene) => {
    await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    const child = scene.made(CHILD, PROGRAM);
    await scene.lists([program, child]);
    scene.holdLooks();
    await scene.killTool();
    const its = scene.made(STRANGER_CHILD, PROGRAM);
    await scene.lists([child, its]);
    assert.deepEqual(await scene.ended(), [CHILD]);
  });
});

test('test 1564: on Windows the guard of a tool killed while a program runs ends the whole tree the program left, also below a process of it that has ended and what its processes started after the kill', async () => {
  await withScene(async (scene) => {
    await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    const child = scene.made(CHILD, PROGRAM);
    const middle = scene.made(MIDDLE, PROGRAM);
    const grandchild = scene.made(GRANDCHILD, MIDDLE);
    await scene.lists([program, child, middle, grandchild]);
    await scene.killTool();
    await scene.guardFindsToolGone();
    const late = scene.made(LATE, CHILD);
    await scene.lists([child, grandchild, late]);
    assert.deepEqual(await scene.ended(), [CHILD, GRANDCHILD, LATE]);
  });
});

test('test 1565: on Windows the guard of a tool killed during a program call leaves alive the process that took the id of a rule runner that had ended by itself, with its child', async () => {
  await withScene(async (scene) => {
    await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    await scene.tool('runner', RUNNER);
    await scene.lists([program, scene.made(RUNNER, ELSEWHERE)]);
    await scene.tool('runner-ended', RUNNER);
    await scene.lists([program, scene.made(RUNNER, ELSEWHERE), scene.made(STRANGER_CHILD, RUNNER)]);
    await scene.killTool();
    assert.deepEqual(await scene.ended(), [PROGRAM]);
  });
});

test('test 1566: on Windows the guard of a tool killed during a program call leaves alive the child of an earlier holder of a rule runner\'s id, which its last list still showed', async () => {
  await withScene(async (scene) => {
    await scene.tool('start', PROGRAM);
    const program = scene.made(PROGRAM, ELSEWHERE);
    const holder = scene.made(RUNNER, ELSEWHERE);
    const its = scene.made(STRANGER_CHILD, RUNNER);
    await scene.lists([program, holder, its]);
    scene.holdLists();
    await scene.tool('runner', RUNNER);
    await scene.killTool();
    await scene.guardFindsToolGone();
    await scene.lists([its]);
    assert.deepEqual(await scene.ended(), []);
  });
});

test('test 1572: on Windows the guard of a tool killed during a program call leaves alive the child of an earlier holder of a rule runner\'s id when a stranger took that id before the guard\'s next look at the tool', async () => {
  await withScene(async (scene) => {
    await scene.tool('start', PROGRAM);
    const its = scene.made(STRANGER_CHILD, RUNNER);
    await scene.tool('runner', RUNNER);
    await scene.lists([its, scene.made(RUNNER, ELSEWHERE)]);
    scene.holdLooks();
    await scene.killTool();
    await scene.lists([its, scene.made(RUNNER, ELSEWHERE)]);
    assert.deepEqual(await scene.ended(), []);
  });
});

test('test 1571: on Windows the guard that did not look at the tool from a program\'s start to the tool\'s end ends what the program had started before the tool told of it', async () => {
  await withScene(async (scene) => {
    await scene.lists([]);
    scene.holdLooks();
    const program = scene.made(PROGRAM, ELSEWHERE);
    const child = scene.made(CHILD, PROGRAM);
    await scene.lists([program, child]);
    await scene.tool('told', PROGRAM, program.at);
    await scene.killTool();
    await scene.lists([child]);
    assert.deepEqual(await scene.ended(), [CHILD]);
  });
});

// A program that ends without reading, and more input than any pipe holds, so writing it fails on every run.
function endsUnread(status: number) {
  return { program: process.execPath, root: process.cwd(), args: ['-e', `process.exit(${status})`], env: process.env, input: Buffer.alloc(8 * 1024 * 1024) };
}

type Reply = ReturnType<typeof runAndWait>;

function runBeside(request: ReturnType<typeof endsUnread>): Promise<Reply> {
  return new Promise((done) => new Runs().start(request, done));
}

test('test 2290: git that ends with a status of its own before it has read its input answers with that status, not with the failed write', async () => {
  for (const reply of [runAndWait(endsUnread(128)), await runBeside(endsUnread(128))]) {
    assert.deepEqual([reply.error, reply.status], [null, 128]);
  }
});

test('test 2291: git that ends with status 0 before it has read its input is an error, so no cut answer passes for a whole one', async () => {
  for (const reply of [runAndWait(endsUnread(0)), await runBeside(endsUnread(0))]) {
    assert.match(reply.error?.code ?? 'none', /^(EPIPE|EOF)$/);
    assert.equal(reply.status, 0);
  }
});

test('test 2440: a command that is woken before its git has ended still gets the answer, however close to its next look the answer comes', () => {
  const { port1: main, port2: command } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const answer = () => main.postMessage({ error: null, status: 7, signal: null, stdout: new Uint8Array(), stderr: new Uint8Array() });
  const reply = wokenEarly(flag, answer, () => askMainThread(command, flag, { program: 'git', args: [], root: '/', env: {} }));
  main.close();
  assert.equal(reply.status, 7);
});
