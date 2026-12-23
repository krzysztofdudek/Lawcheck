#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, MessageChannel, Worker } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import { serveGit } from './adapters/git/channel.js';
import { progressBuffer } from './adapters/machine/step-record.js';
import { builtFrom } from './adapters/own-files/package.js';
import { absolutePath } from './adapters/processes/find-program.js';
import { serveGuard } from './adapters/processes/guard-process.js';
import { NO_CURRENT_FOLDER } from './adapters/processes/start-program.js';
import { internalError, isHeapFull } from './core/report/errors.js';
import type { ErrorItem } from './core/report/shapes.js';
import { safeText } from './core/text/escapes.js';
import { useKeys } from './keys.js';
import { readFromCommand } from './protocol/command-thread.js';
import type { CommandStart } from './protocol/command-thread.js';
import { lastStep } from './protocol/progress-layout.js';
import { RunEnding } from './run-ending.js';
import { commandNamed } from './steps/opening/args.js';
import { watchMemory, watchSteps } from './watches.js';

interface Watched {
  progress: SharedArrayBuffer;
  heapError: () => ErrorItem;
}

function passOnTo(ending: RunEnding, worker: Worker, { progress, heapError }: Watched): void {
  worker.on('message', (data: unknown) => {
    if (ending.leaving) return;
    const message = readFromCommand(data);
    if (message.kind === 'warn') ending.passOn(safeText(message.line) + '\n');
    else if (message.kind === 'stderr') ending.passOn(message.text);
    else ending.writeOut(message.stdout, message.code);
  });
  worker.on('error', (error) => ending.fail(isHeapFull(error) ? heapError() : internalError(error)));
  // Node ends the thread by itself once it has nothing left to wait for, also when the event it waited for was lost.
  worker.on('exit', () => {
    if (!ending.writing) ending.fail(internalError(new Error(`the command ended without a result while ${lastStep(progress).what}`)));
  });
}

// The command runs in a worker, so a signal is answered while the command is busy in code that never yields, such as a regular expression. The handlers of the signals are in place before the worker loads the command and its modules.
export function start(): void {
  absolutePath(process.env);
  if (process.platform === 'win32') process.env[NO_CURRENT_FOLDER] = '1';
  useKeys(process.env);
  const argv = process.argv.slice(2);
  const command = commandNamed(argv);
  const toGit = new MessageChannel();
  const gitFlag = new SharedArrayBuffer(4);
  const gits = serveGit(toGit.port1, gitFlag);
  const endWorker = () => {
    gits.end();
    return worker.terminate();
  };
  const json = argv.includes('--json');
  const ending = new RunEnding({ json, tap: !json && command === 'check' && argv.includes('--tap'), command, endWorker });
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => ending.signalled(signal));
  const progress = progressBuffer();
  const toGuard = new MessageChannel();
  const guardWritten = new SharedArrayBuffer(4);
  serveGuard(toGuard.port1, guardWritten);
  const given: CommandStart<MessagePort> = {
    argv,
    cwd: process.cwd(),
    progress,
    git: toGit.port2,
    gitFlag,
    guard: toGuard.port2,
    guardWritten,
  };
  const worker = new Worker(builtFrom(new URL('./work.ts', import.meta.url)), {
    workerData: given,
    transferList: [toGit.port2, toGuard.port2],
    stdout: false,
    stderr: false,
  });
  watchSteps(progress, ending);
  passOnTo(ending, worker, { progress, heapError: watchMemory(progress, ending, command ?? 'check') });
}

function startedFile(): string | null {
  try {
    return process.argv[1] === undefined ? null : realpathSync(process.argv[1]);
  } catch {
    // A script path that cannot be resolved is not this file started as a program.
    return null;
  }
}

// dist/bin.cjs calls start() itself, so this module starts the tool only when it is the program.
if (isMainThread && startedFile() === fileURLToPath(import.meta.url)) start();
