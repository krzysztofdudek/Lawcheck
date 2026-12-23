import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, closeSync, constants, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { append, D, D_PATH, GIT_ENV, inTemp, LAW, newRepository, pathWith, programDir, setRule, startLawcheck, withSample, write } from '../acceptance/helpers.ts';
import { CLI, platformSkip, startByHand, startProgram, waitUntil } from '../harness/tool.ts';
import { assertSameText, run } from './support.ts';

const LOST = /^error\[file-unwritable\]  standard output cannot be written \(([A-Z]+)\), so the result is lost\n$/;

// Every command, in the sample on work with D added: a failing check, a passing one, an error, JSON, and each other command.
const COMMANDS: string[][] = [
  ['--version'],
  ['--help'],
  ['check', '--help'],
  ['check', '--base', 'main'],
  ['check', '--base', 'main', '--json'],
  ['check', '--base', 'main', '--full'],
  ['check', 'src/cli/main.ts'],
  ['check', '--base', 'nope'],
  ['prime'],
  ['docs'],
  ['docs', 'law'],
  ['explain', 'src/core/price.ts'],
  ['try', 'no-todo', 'src/core/tax.ts'],
  ['doctor'],
];

async function everyCommand(stdout: () => number, expectCode: (code: string) => void): Promise<void> {
  await withSample(async (s) => {
    write(s, D_PATH, D);
    for (const args of COMMANDS) {
      const fd = stdout();
      try {
        const result = await startByHand(s, args, GIT_ENV, { stdout: fd });
        const lost = LOST.exec(result.stderr);
        assert.ok(lost, `${args.join(' ')}: ${JSON.stringify(result.stderr)}`);
        expectCode(lost![1]!);
        assert.equal(result.code, 2, args.join(' '));
      } finally {
        closeSync(fd);
      }
    }
  });
  await inTemp(async (dir) => {
    const repo = newRepository(dir);
    const fd = stdout();
    try {
      const result = await startByHand(repo, ['init'], GIT_ENV, { stdout: fd });
      assert.ok(LOST.test(result.stderr), result.stderr);
      assert.equal(result.code, 2);
    } finally {
      closeSync(fd);
    }
  });
}

test('test 240: S1-6, S5-13, S8-8, every command writing to /dev/full ends with exit 2 and says the result is lost', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  await everyCommand(() => openSync('/dev/full', 'w'), (code) => assert.equal(code, 'ENOSPC'));
});

test('test 240: S1-6, S5-13, S8-8, every command writing to an output opened only for reading ends with exit 2', async () => {
  await inTemp(async (dir) => {
    const file = join(dir, 'read-only');
    writeFileSync(file, '');
    await everyCommand(() => openSync(file, 'r'), (code) => assert.ok(['EBADF', 'EPERM', 'EACCES'].includes(code), code));
  });
});

test('test 240: S1-6, a closed standard output is the same as one sent to /dev/null', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  await withSample(async (s) => {
    append(s, 'src/cli/main.ts', "console.log('done');\n");
    for (const args of [['check', '--base', 'main'], ['prime'], ['--version']]) {
      const closed = await startByHand(s, args, GIT_ENV, { redirect: '>&-' });
      const devNull = await startByHand(s, args, GIT_ENV, { redirect: '>/dev/null' });
      assert.equal(closed.code, devNull.code, args.join(' '));
      assert.equal(closed.stderr, devNull.stderr, args.join(' '));
      assert.equal(closed.code, 0, args.join(' '));
    }
    write(s, D_PATH, D);
    assert.equal((await startByHand(s, ['check', '--base', 'main'], GIT_ENV, { redirect: '>&-' })).code, 1);
    assert.equal((await startByHand(s, ['check', '--base', 'main'], GIT_ENV, { redirect: '>/dev/null' })).code, 1);
  });
});

test('test 240: S8-8, a reader that stops early ends the run with its own code and nothing on standard error', async () => {
  const many = "export function check() { return Array.from({ length: 60000 }, () => ({ message: 'm' })); }\n";
  await withSample(
    async (s) => {
      write(s, D_PATH, D);
      const { code, stderr } = await startByHand(s, ['check', '--base', 'main', '--json'], GIT_ENV, { closeAfterFirst: true });
      assert.equal(stderr, '');
      assert.equal(code, 1);
    },
    { onMain: (s) => setRule(s, 'no-console', many) },
  );
});

const LATE_READER = fileURLToPath(new URL('../harness/late-reader.mjs', import.meta.url));

test('test 1353: a caller that takes standard error only after the result is written gets every line a rule printed, and the code of the result', async () => {
  const line = `${'noise '.repeat(100)}\n`;
  const flood = "export function check() { const line = 'noise '.repeat(100); for (let i = 0; i < 2000; i++) console.log(line); return [{ message: 'm' }]; }\n";
  await withSample(
    async (s) => {
      for (let i = 0; i < 10; i++) write(s, `src/core/f${i}.ts`, `export const a = ${i};\n`);
      const result = await startProgram([LATE_READER, CLI, 'result', 'check', '--base', 'main', '--json'], s, GIT_ENV, { stderr: /^noise / }).ended;
      assert.equal(JSON.parse(result.stdout).findings.length, 10);
      assert.equal(result.code, 1);
      assertSameText(result.stderr, line.repeat(20_000), 'standard error');
    },
    { onMain: (s) => setRule(s, 'no-console', flood) },
  );
});

test('test 1355: a run that memory-too-large ends while its caller has not taken standard error exits at once with exit 2 and one result', async () => {
  // 64 KiB of `a<a,` take more memory to read than one file may add, and the rule prints 12 MB before it asks for them.
  const floodThenUses = "export async function check({ files: [file] }) { const line = 'noise '.repeat(100); for (let i = 0; i < 20000; i++) console.log(line); await file.uses(); return []; }\n";
  await withSample(
    async (s) => {
      write(s, 'src/core/big.ts', 'a<a,'.repeat(16 * 1024));
      const result = await startProgram([LATE_READER, CLI, 'exit', 'check', '--base', 'main', '--json'], s, GIT_ENV, { stderr: /^noise /, budget: 'LIMITS_RUN_MS' }).ended;
      const errors = JSON.parse(result.stdout).errors as { code: string; file: string | null }[];
      assert.deepEqual(errors.map((error) => [error.code, error.file]), [['memory-too-large', 'src/core/big.ts']]);
      assert.equal(result.code, 2);
    },
    { onMain: (s) => setRule(s, 'no-console', floodThenUses) },
  );
});

test('test 2443: a run whose parser is full before the run is past its memory waits for no reader of standard error either', async () => {
  const floodThenTree = "export async function check({ files: [file] }) { const line = 'noise '.repeat(100); for (let i = 0; i < 20000; i++) console.log(line); await file.tree(); return []; }\n";
  await withSample(
    async (s, dir) => {
      write(s, 'src/core/big.ts', 'a<a,'.repeat(2048));
      // The parser may take 40 MiB here, so it is full long before the run reaches its own memory. On a computer that gives memory fast, it is full first with its 2048 MiB too.
      const hook = join(dir, 'small-parser.mjs');
      writeFileSync(hook, 'const { Memory } = WebAssembly;\nWebAssembly.Memory = class extends Memory { constructor(given) { super({ ...given, maximum: 640 }); } };\n');
      const env = { ...GIT_ENV, NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` };
      const result = await startProgram([LATE_READER, CLI, 'exit', 'check', '--base', 'main', '--json'], s, env, { stderr: /^noise / }).ended;
      const errors = JSON.parse(result.stdout).errors as { code: string; message: string }[];
      assert.deepEqual(errors.map(({ code }) => code), ['memory-too-large']);
      assert.match(errors[0]!.message, /^the parser reached /);
      assert.equal(result.code, 2);
    },
    { onMain: (s) => setRule(s, 'no-console', floodThenTree) },
  );
});

// The hook brings the main thread, at the exit of the process, into the state a large result can leave it in: V8 compiles its functions on a background thread, and that thread needs memory while the bytes of the result have put the heap far past its limit and a collection has begun. How many calls V8 wants before it compiles a function differs between versions of Node, so each function is called one time more than the one before it. In that state process.exit hangs in some runs and not in others, so the hook also writes how the run left: a call of process.exit is red on every try.
const COMPILES_AT_EXIT = [
  "import { isMainThread, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';",
  "import { writeFileSync } from 'node:fs';",
  'if (isMainThread) {',
  "  const lines = Array.from({ length: 5000 }, (_, k) => `if (a[${k % 60}] > ${k}) s += a[${k % 60}] * ${k}; else s ^= a[${k % 60}] + s;`).join('\\n');",
  '  const input = Array.from({ length: 60 }, (_, i) => i);',
  '  const held = [];',
  '  const exit = process.exit;',
  "  let left = 'by itself';",
  "  process.exit = function (code) { left = 'by process.exit'; return exit.call(process, code); };",
  "  process.on('exit', () => {",
  "    const large = Array.from({ length: 6 }, (_, i) => new Function('a', `let s = ${i}; ${lines} return s;`));",
  '    large.forEach((one, calls) => { for (let i = 0; i < calls; i++) one(input); });',
  '    const { port1, port2 } = new MessageChannel();',
  '    const bytes = new ArrayBuffer(64 * 1024 * 1024);',
  '    port2.postMessage(bytes, [bytes]);',
  '    gc();',
  '    for (const one of large) one(input);',
  '    held.push(receiveMessageOnPort(port1).message, new ArrayBuffer(1024 * 1024));',
  "    writeFileSync(process.env.LAWCHECK_TEST_EXIT, left);",
  '  });',
  '}',
  '',
].join('\n');
const COMPILE_IN_BACKGROUND = ['--expose-gc', '--concurrent-sparkplug', '--baseline-batch-compilation-threshold=1', '--invocation-count-for-feedback-allocation=1'];

test('test 1900: a run ends by itself, with its whole result and its code, while V8 still compiles code of the main thread and waits for that thread to collect its heap', async () => {
  await withSample(async (s, dir) => {
    const hook = join(dir, 'compiles.mjs');
    const seen = join(dir, 'exit.txt');
    writeFileSync(hook, COMPILES_AT_EXIT);
    write(s, 'src/core/discount.ts', "console.log('x');\n");
    const result = await run(s, ['check', '--base', 'main', '--json'], { env: { LAWCHECK_TEST_EXIT: seen }, node: [...COMPILE_IN_BACKGROUND, '--import', pathToFileURL(hook).href], outside: ['exit.txt'] });
    assert.equal(result.code, 1);
    assert.equal(JSON.parse(result.stdout).result, 'fail');
    assert.equal(readFileSync(seen, 'utf8'), 'by itself');
  });
});

test('test 1901: a run exits with its code although a module of the user holds the process with a timer', async () => {
  await withSample(async (s, dir) => {
    const hook = join(dir, 'timer.mjs');
    writeFileSync(hook, "import { isMainThread } from 'node:worker_threads';\nif (isMainThread) setInterval(() => {}, 60_000);\n");
    write(s, 'src/core/discount.ts', "console.log('x');\n");
    const result = await run(s, ['check', '--base', 'main', '--json'], { node: ['--import', pathToFileURL(hook).href] });
    assert.equal(result.code, 1);
    assert.equal(JSON.parse(result.stdout).result, 'fail');
  });
});

// The hook writes how the run left. In a process whose memory holds a large result, process.exit can wait forever for a thread of V8, but only now and then, so a call of it is red on every try.
const LEFT_BY = [
  "import { isMainThread } from 'node:worker_threads';",
  "import { writeFileSync } from 'node:fs';",
  "if (isMainThread && (process.argv[1] ?? '').endsWith('cli.js')) {",
  '  const exit = process.exit;',
  "  let left = 'by itself';",
  "  process.exit = function (code) { left = 'by process.exit'; return exit.call(process, code); };",
  "  process.on('exit', () => writeFileSync(process.env.LAWCHECK_TEST_EXIT, left));",
  '}',
  '',
].join('\n');

function leftBy(dir: string): { env: NodeJS.ProcessEnv; left: () => string } {
  const hook = join(dir, 'left.mjs');
  const seen = join(dir, 'exit.txt');
  writeFileSync(hook, LEFT_BY);
  return { env: { NODE_OPTIONS: `--import=${pathToFileURL(hook).href}`, LAWCHECK_TEST_EXIT: seen }, left: () => readFileSync(seen, 'utf8') };
}

// Brings a run past its memory at once, holds standard output as a slow caller does until the command gives its result, and lets it go then. With `crash` the command breaks at that moment instead.
const ENDS_TWICE = (how: string) => `import { isMainThread, Worker } from 'node:worker_threads';
if (isMainThread) {
  process.memoryUsage.rss = () => 2 ** 40;
  const held = [];
  process.stdout.write = (...given) => held.push(given) === 0;
  const { emit } = Worker.prototype;
  Worker.prototype.emit = function (name, data) {
    if (name !== 'message' || data?.kind !== 'done') return emit.call(this, name, data);
    emit.call(this, ...(${JSON.stringify(how)} === 'crash' ? ['error', new Error('the command broke')] : [name, data]));
    delete process.stdout.write;
    for (const given of held) process.stdout.write(...given);
    return true;
  };
}
`;

test('test 2444: a run that a limit ends gives that one result, though its command finishes or crashes while the caller has not taken it', async () => {
  for (const how of ['result', 'crash']) {
    await withSample(async (s, dir) => {
      const hook = join(dir, 'ends-twice.mjs');
      writeFileSync(hook, ENDS_TWICE(how));
      const { code, stdout, stderr } = await run(s, ['check', '--base', 'main', '--json'], { node: ['--import', pathToFileURL(hook).href] });
      const errors = JSON.parse(stdout).errors as { code: string }[];
      assert.deepEqual([how, code, errors.map((error) => error.code), stderr], [how, 2, ['memory-too-large'], '']);
    });
  }
});

test('test 1902: a run that a signal ends while its caller has not taken the result or standard error ends by itself, without process.exit', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  const many = "export function check({ files: [file] }) { const out = []; for (let i = 0; i < 9000; i++) out.push({ line: 1, message: `${file.path} ${i} ${'x'.repeat(375)}` }); return out; }\n";
  const flood = "export function check() { const line = 'noise '.repeat(100); for (let i = 0; i < 20000; i++) console.log(line); return [{ message: 'm' }]; }\n";
  await withSample(
    async (s, dir) => {
      const { env, left } = leftBy(dir);
      const result = await startProgram([LATE_READER, CLI, 'signal', 'check', '--full', '--json'], s, GIT_ENV, { env, stderr: /^error\[stopped\]  stopped by SIGTERM\n$/, outside: ['exit.txt'] }).ended;
      assert.equal(result.code, 2);
      assert.ok(result.stdout.length < 9_000_000, `the caller took ${result.stdout.length} characters`);
      assert.equal(left(), 'by itself');
    },
    { onMain: (s) => setRule(s, 'no-console', many) },
  );
  await withSample(
    async (s, dir) => {
      write(s, 'src/core/discount.ts', 'export const d = 1;\n');
      const { env, left } = leftBy(dir);
      const running = startProgram([LATE_READER, CLI, 'exit', 'check', '--base', 'main', '--json'], s, GIT_ENV, { env, stderr: /^noise /, outside: ['exit.txt'] });
      await running.output(/\n\}\n$/, 'stdout');
      running.kill('SIGTERM');
      const result = await running.ended;
      assert.equal(result.code, 1);
      assert.ok(result.stderr.length < 'noise '.repeat(100).length * 20_000);
      assert.equal(left(), 'by itself');
    },
    { onMain: (s) => setRule(s, 'no-console', flood) },
  );
});

test('test 1905: a signal ends a run whose caller takes neither the result nor standard error, though the line that says it was stopped can no longer be written', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  const both = "export function check({ files: [file] }) { const line = 'noise '.repeat(100); for (let i = 0; i < 20000; i++) console.log(line); const out = []; for (let i = 0; i < 9000; i++) out.push({ line: 1, message: `${file.path} ${i} ${'x'.repeat(375)}` }); return out; }\n";
  await withSample(
    async (s, dir) => {
      const { env, left } = leftBy(dir);
      const result = await startProgram([LATE_READER, CLI, 'signal', 'check', '--full', '--json'], s, GIT_ENV, { env, stderr: /^noise /, outside: ['exit.txt'] }).ended;
      assert.equal(result.code, 2);
      assert.ok(result.stdout.length < 9_000_000, `the caller took ${result.stdout.length} characters`);
      assert.ok(!result.stderr.includes('error[stopped]'));
      assert.equal(left(), 'by itself');
    },
    { onMain: (s) => setRule(s, 'no-console', both) },
  );
});

test('test 1903: a signal while git runs ends the run by itself, though a program git started still holds the output of git', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  await withSample(async (s, dir) => {
    const { env, left } = leftBy(dir);
    const started = join(dir, 'git.started');
    write(dir, 'bin/git', `#!/bin/sh\ncase "$*" in *"ls-files -z --cached"*) sleep 3 & : > "${started}"; exec sleep 30;; esac\nexec "${join(programDir('git'), 'git')}" "$@"\n`);
    chmodSync(join(dir, 'bin', 'git'), 0o755);
    const running = startLawcheck(s, ['check', '--base', 'main'], { env: { ...env, PATH: pathWith(join(dir, 'bin')) }, outside: ['git.started', 'exit.txt'] });
    assert.ok(await waitUntil(() => existsSync(started), 'RUN_BUDGET_MS'), 'git did not start');
    running.kill('SIGTERM');
    const result = await running.ended;
    assert.match(result.stdout, /^error\[stopped\]  stopped by SIGTERM$/m);
    assert.equal(result.code, 2);
    assert.equal(left(), 'by itself');
  });
});

// The hook holds the process after the run is over, and sends the signal once the worker of the command has ended, so it always comes while the run leaves.
const SIGNAL_WHILE_LEAVING = [
  "import workers from 'node:worker_threads';",
  "import { syncBuiltinESMExports } from 'node:module';",
  'if (workers.isMainThread) {',
  '  setInterval(() => {}, 60_000);',
  '  const Base = workers.Worker;',
  "  workers.Worker = class extends Base { constructor(...args) { super(...args); this.once('exit', () => process.kill(process.pid, 'SIGTERM')); } };",
  '  syncBuiltinESMExports();',
  '}',
  '',
].join('\n');

test('test 1904: a signal after the whole result is written leaves the result, its code and an empty standard error', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  await withSample(async (s, dir) => {
    const hook = join(dir, 'signal.mjs');
    writeFileSync(hook, SIGNAL_WHILE_LEAVING);
    const result = await run(s, ['check', '--base', 'main'], { node: ['--import', pathToFileURL(hook).href] });
    assert.equal(result.stdout, 'lawcheck: PASS  nothing changed against main\n');
    assert.equal(result.stderr, '');
    assert.equal(result.code, 0);
  });
});

// The read of a pipe that nobody writes stands for any call of the system that does not return, such as one on a network drive that is gone: Node cannot end a thread inside it. A pipe opens for writing without a wait only once its reader is inside the call.
test('test 2441: a run whose command stands in a call of the system that never returns ends as stopped at a signal', async (t) => {
  const skipped = platformSkip('the whole test');
  if (skipped !== null) return t.skip(skipped);
  await withSample(async (s, dir) => {
    const pipe = join(dir, 'pipe');
    const hook = join(dir, 'hook.mjs');
    execFileSync('mkfifo', [pipe]);
    writeFileSync(hook, `import { isMainThread } from 'node:worker_threads';\nimport { readFileSync } from 'node:fs';\nif (!isMainThread) readFileSync(${JSON.stringify(pipe)}, 'utf8');\n`);
    const running = startLawcheck(s, ['check', '--base', 'main'], { node: ['--import', pathToFileURL(hook).href] });
    let held: number | null = null;
    const isRead = () => {
      try {
        held = openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK);
        return true;
      } catch {
        // ENXIO: the command has not opened the pipe yet.
        return false;
      }
    };
    try {
      assert.ok(await waitUntil(isRead, 'RUN_BUDGET_MS'), 'the command did not read the pipe');
      running.kill('SIGTERM');
      const result = await running.ended;
      assert.match(result.stdout, /^error\[stopped\] {2}stopped by SIGTERM$/m);
      assert.equal(result.code, 2);
    } finally {
      if (held !== null) closeSync(held);
    }
  });
});

test('test 2442: a run whose thread has nothing left to wait for, as when the event of its step is lost, ends with an error that names the step', async () => {
  await withSample(async (s, dir) => {
    const hook = join(dir, 'hook.mjs');
    writeFileSync(hook, "import { isMainThread } from 'node:worker_threads';\nif (!isMainThread) WebAssembly.instantiate = () => new Promise(() => undefined);\n");
    writeFileSync(join(s, '.lawcheck/law.yaml'), `${LAW}  cs:\n    paths: ["cs/**"]\n    may_use: [cs]\n`);
    write(s, 'cs/App.cs', 'class App { }\n');
    const result = await run(s, ['check', '--base', 'main'], { node: ['--import', pathToFileURL(hook).href], internal: true });
    assert.equal(result.code, 2);
    assert.match(result.stdout, /^error\[internal\] {2}the command ended without a result while reading the uses of cs\/App\.cs$/m);
  });
});
