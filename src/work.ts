import { parentPort, workerData } from 'node:worker_threads';
import { threadPort } from './protocol/parse-thread.js';
import type { MessagePort } from 'node:worker_threads';
import { main } from './main.js';
import { readCommandStart } from './protocol/command-thread.js';
import type { FromCommand } from './protocol/command-thread.js';
import { git, lifetime, record } from './thread.js';

const start = readCommandStart<MessagePort>(workerData);
const port = threadPort(parentPort);
const toMain = (message: FromCommand, transfer: ArrayBuffer[] = []) => port.postMessage(message, transfer);
record.attach(start.progress);
// The worker's own standard error reaches the main thread by another channel than its result, so a line written just before the end could be lost; on the channel of the result it comes first.
Object.defineProperty(process.stderr, 'write', {
  value: (chunk: string | Uint8Array, ...rest: unknown[]) => {
    toMain({ kind: 'stderr', text: typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk) });
    const done = rest.find((item) => typeof item === 'function');
    if (typeof done === 'function') done();
    return true;
  },
  writable: true,
  configurable: true,
  enumerable: true,
});
git.throughMainThread(start.git, start.gitFlag);
lifetime.guardThroughMainThread(start.guard, start.guardWritten);
record.step('starting');
setInterval(() => record.alive(), 1000).unref();
const warn = (line: string) => toMain({ kind: 'warn', line });

async function runCommand(): Promise<void> {
  const result = await main(start.argv, { cwd: start.cwd, env: process.env, warn });
  record.step('writing the result');
  const stdout = new TextEncoder().encode(result.stdout);
  toMain({ kind: 'done', code: result.code, stdout, limit: result.limit === true }, [stdout.buffer]);
}

// Not awaited here: when nothing is left to wait for, Node prints a line of this file for an await at the top of a module, beside the error that names the step.
void runCommand();
