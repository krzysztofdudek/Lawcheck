import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseArguments } from '../../dist/commands/check/options.js';
import { main } from '../../dist/main.js';
import { MEMORY_BYTES } from '../../dist/core/report/limits.js';
import { memoryError } from '../../dist/memory-error.js';
import { readerGone } from '../../dist/run-ending.js';
import { progressBuffer } from '../../dist/adapters/machine/step-record.js';
import { lastStep } from '../../dist/protocol/progress-layout.js';
import { record } from '../../dist/thread.js';
import { platformSkip } from '../harness/tool.ts';

const context = { cwd: '/', env: {} };

test('check-slice §6: a command that throws ends in exit 2 with internal', async () => {
  const result = await main(['check'], context, async () => {
    throw new Error('the handler broke\nsecond line');
  });
  assert.equal(result.code, 2);
  assert.match(result.stdout, /^error\[internal\] {2}the handler broke$/m);
  assert.doesNotMatch(result.stdout, /second line/);
  const json = await main(['check', '--json'], context, async () => {
    throw new TypeError('boom');
  });
  assert.equal(json.code, 2);
  assert.equal(JSON.parse(json.stdout).errors[0].code, 'internal');
});

test('check-slice §4: arguments', () => {
  const plain = { full: false, strict: false, base: null, lawFrom: null, law: null, tap: false, review: false, again: false, maxCalls: null, paths: [] };
  assert.deepEqual(parseArguments(['check']), { options: plain });
  assert.deepEqual(parseArguments(['check', '--json', '--base', 'main', '--full']), { options: { ...plain, full: true, base: 'main' } });
  assert.deepEqual(parseArguments(['check', '--strict']), { options: { ...plain, full: true, strict: true } });
  assert.deepEqual(parseArguments(['check', '--max-calls', '0', '--again', '--review']), { options: { ...plain, review: true, again: true, maxCalls: 0 } });
  assert.deepEqual(parseArguments(['check', '--review', '--max-calls', '007']), { options: { ...plain, review: true, maxCalls: 7 } });
  for (const argv of [[], ['fix'], ['check', 'src', '--full'], ['check', '--base'], ['check', '--base', '-x'], ['check', '--base=main'], ['check', '--full', '--full'], ['check', '--json', '--json'], ['check', '--base', 'a', '--base', 'b'], ['check', '--strict', '--strict'], ['check', '--staged'], ['check', '--no-scripts'], ['check', '--dry-run'], ['check', '--review', '--max-calls', '1.5'], ['check', '--review', '--max-calls', ''], ['check', '--max-calls', '1']]) {
    assert.ok('problem' in parseArguments(argv), argv.join(' '));
  }
});

test('commands-slice §2: version and help exit 0', async () => {
  assert.deepEqual(await main(['--version'], context), { code: 0, stdout: '0.1.0\n' });
  for (const [argv, first] of [[['--help'], 'usage: lawcheck <command> [<arguments>] [--json]'], [['check', '--help'], 'usage: lawcheck check [--full] [--strict] [--base <ref>] [--law <folder> | --law-from <ref>] [--review [--again] [--max-calls <n>]] [--sarif <file>] [--json | --tap]']] as const) {
    const result = await main([...argv], context);
    assert.equal(result.code, 0);
    assert.equal(result.stdout.split('\n')[0], first);
  }
});

test('test 240: R-82, a write that fails because the reader is gone is not a lost result, whichever code the system gives for it', () => {
  for (const code of ['EPIPE', 'ENOTCONN']) assert.equal(readerGone(Object.assign(new Error(code), { code })), true, code);
  for (const code of ['ENOSPC', 'EBADF', 'EPERM', 'EACCES', 'EIO']) assert.equal(readerGone(Object.assign(new Error(code), { code })), false, code);
  assert.equal(readerGone(new Error('no code')), false);
  assert.equal(readerGone(null), false);
});

test('R-121: memory-too-large names a step that fits what the run was reading: a may_use list, a script rule, a companion, or a file read for what it declares', () => {
  const next = (found: 'file' | 'run', what: string, file: string | null) => memoryError(found, { what, file, command: 'check', room: { bound: MEMORY_BYTES, allowed: MEMORY_BYTES } }).next;
  const larger = 'run Lawcheck on a machine with more memory';
  const then = 'then run lawcheck check again';
  const again = `or ${larger}, ${then}`;
  assert.equal(next('file', 'reading the uses of a.ts', 'a.ts'), `${larger}, or ask the user to leave a.ts out of the types whose may_use is in force, ${then}`);
  assert.equal(next('file', 'reading the uses of a.ts for the script rule no-todo', 'a.ts'), `keep the rule no-todo from calling uses() on a.ts, ${larger}, or ask the user to leave a.ts out of the types that list the rule no-todo, ${then}`);
  assert.equal(next('file', 'reading the tree of a.ts for the script rule no-todo', 'a.ts'), `keep the rule no-todo from calling tree() on a.ts, ${larger}, or ask the user to leave a.ts out of the types that list the rule no-todo, ${then}`);
  assert.equal(next('file', 'reading the uses of a.ts for the companion of the reviewer rule spec-of-test', 'a.ts'), `keep the companion of the rule spec-of-test from calling uses() on a.ts, ${larger}, or ask the user to leave a.ts out of the types that list the rule spec-of-test, ${then}`);
  assert.equal(next('file', 'reading what A.cs declares for the script rule no-todo', 'A.cs'), `${larger}, or ask the user to keep A.cs out of the files git lists here (git rm --cached, and a line in .gitignore), since Lawcheck reads it for what it declares, ${then}`);
  assert.equal(next('run', 'resolving the uses for the script rule no-todo', null), `${larger}, ${then}`);
  assert.equal(next('run', 'resolving the uses', null), `${larger}, ${then}`);
  assert.equal(next('file', 'reading a.ts for the project-wide rule key-files', 'a.ts'), `keep the rule key-files from calling read() on a.ts, ${again}`);
  assert.equal(next('file', 'reading the tree of a.ts for the project-wide rule key-files', 'a.ts'), `keep the rule key-files from calling tree() on a.ts, ${again}`);
  assert.equal(next('run', 'judging the whole project for the project-wide rule key-files', null), `keep the rule key-files from reading so much, ${again}`);
  assert.equal(next('file', 'judging the whole project for the project-wide rule key-files', 'a.ts'), `keep the rule key-files from reading a.ts, ${again}`);
});

test('test 277: memory-too-large names the whole rule and file of a step whose path is long, and past the longest path the rule still', () => {
  const progress = progressBuffer();
  record.attach(progress);
  const rule = 'no-console-in-core';
  const next = () => {
    const last = lastStep(progress);
    return memoryError('file', { ...last, command: 'check', room: { bound: MEMORY_BYTES, allowed: MEMORY_BYTES } }).next;
  };
  for (const length of [205, 240, 4_096, 32_767]) {
    const path = `src/${'a'.repeat(length - 7)}.ts`;
    record.step(`reading the uses of ${path} for the script rule ${rule}`, path);
    assert.equal(next(), `keep the rule ${rule} from calling uses() on ${path}, run Lawcheck on a machine with more memory, or ask the user to leave ${path} out of the types that list the rule ${rule}, then run lawcheck check again`, `a path of ${length}`);
  }
  const path = `src/${'a'.repeat(40_000)}.ts`;
  record.step(`reading the tree of ${path} for the companion of the reviewer rule ${rule}`, path);
  assert.match(next()!, new RegExp(`^keep the companion of the rule ${rule} from calling tree\\(\\) on .+, run Lawcheck on a machine with more memory, or ask the user to leave .+ out of the types that list the rule ${rule}, then run lawcheck check again$`));
});

// A program that ends as a run that passed its memory does, after what the test puts before it.
function endsForMemory(before: string): string {
  const ending = new URL('../../dist/run-ending.js', import.meta.url).href;
  return `${before}
    const { RunEnding } = await import(${JSON.stringify(ending)});
    new RunEnding({ json: false, command: 'check', endWorker: async () => undefined }).fail({ code: 'memory-too-large', file: null, message: 'too much', next: 'less' });`;
}

const asProgram = (text: string) => ['--input-type=module', '-e', text];

test('test 2123: a run that passed its memory ends with exit 2 and its whole error where no shell can be started', () => {
  const noShell = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    const real = fs.accessSync; fs.accessSync = (path, mode) => real(path === '/bin/sh' ? '/nowhere/sh' : path, mode); syncBuiltinESMExports();
    const { execve } = process; if (execve) process.execve = (path, ...given) => execve(path === '/bin/sh' ? '/nowhere/sh' : path, ...given);`;
  const { status, signal, stdout, stderr } = spawnSync(process.execPath, asProgram(endsForMemory(noShell)), { encoding: 'utf8' });
  assert.deepEqual([status, signal, stderr], [2, null, '']);
  assert.match(stdout, /error\[memory-too-large\] {2}too much\n[^]*next: less\n$/);
});

test('test 2124: a run that passed its memory leaves a pipe it shares with later programs as it found it', (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  // The flag that makes a write fail while the pipe is full. Linux shows the flags of an open file in octal; macOS shows them nowhere, and there the perl of the system asks for them.
  const [flag, shown] = process.platform === 'linux' ? [0o4000, 'grep flags /proc/self/fdinfo/3'] : [0x4, "/usr/bin/perl -MFcntl -e 'open(my $f, q(>&=3)) or die; printf qq(flags: %o\\n), fcntl($f, F_GETFL, 0)'"];
  const script = `("$0" --input-type=module -e "$1"; echo "exit $?" >&2; ${shown} 3>&1 >&2) | cat`;
  const { stderr } = spawnSync('/bin/sh', ['-c', script, process.execPath, endsForMemory('')], { encoding: 'utf8' });
  const [, code, flags] = /^exit (\d+)\nflags:\s+(\d+)\n$/.exec(stderr) ?? [];
  assert.deepEqual([code, Number.parseInt(flags ?? '', 8) & flag], ['2', 0], stderr);
});
