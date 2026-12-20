import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { dirname } from 'node:path';
import { receiveMessageOnPort } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import { readGuardCall, readGuardRefusal } from '../../protocol/guard-lines.js';
import type { GuardCall, GuardRefusal } from '../../protocol/guard-lines.js';
import { GUARD } from '../own-files/package.js';

// start is false for a line that only takes something back, which starts no guard.
export interface GuardLink {
  tell(line: string, start: boolean): void;
}

export class GuardProcess implements GuardLink {
  private child: ChildProcess | null = null;

  tell(line: string, start: boolean, written: () => void = () => undefined): void {
    if (this.child === null && !start) return written();
    this.started().stdin!.write(line, written);
  }

  private started(): ChildProcess {
    if (this.child === null) {
      this.child = spawn(process.execPath, [GUARD], { cwd: dirname(GUARD), stdio: ['pipe', 'ignore', 'ignore'], detached: true });
      this.child.on('error', () => undefined);
      this.child.stdin!.on('error', () => undefined);
      this.child.unref();
      (this.child.stdin as unknown as { unref(): void }).unref();
    }
    return this.child;
  }
}

// On Windows Node holds a second write to a pipe in one turn of the loop until the first is reported done, which happens on a later turn, so a line written just before a folder is made can still be in the tool when SIGKILL ends it, and the guard never learns of the folder. A thread cannot wait for its own write, so the worker hands each line to the main thread, which owns the guard, and goes on only once the main thread has written it.
export class GuardOfMainThread implements GuardLink {
  private readonly written: Int32Array;

  constructor(
    private readonly port: MessagePort,
    written: SharedArrayBuffer,
  ) {
    this.written = new Int32Array(written);
  }

  tell(line: string, start: boolean): void {
    Atomics.store(this.written, 0, 0);
    this.port.postMessage({ line, start } satisfies GuardCall);
    while (Atomics.load(this.written, 0) === 0) Atomics.wait(this.written, 0, 0);
    const reply = receiveMessageOnPort(this.port);
    if (reply === undefined) return;
    const { message, code } = readGuardRefusal(reply.message);
    throw Object.assign(new Error(message), { code });
  }
}

export function serveGuard(port: MessagePort, written: SharedArrayBuffer): void {
  const guard = new GuardProcess();
  const flag = new Int32Array(written);
  const done = () => {
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
  };
  // A guard that cannot be started fails the call that told it, in the worker, as when the worker started the guard; thrown on the main thread it would end the tool with no result and exit 1.
  port.on('message', (message: unknown) => {
    const { line, start } = readGuardCall(message);
    try {
      guard.tell(line, start, done);
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      port.postMessage({ message: said, code: (error as NodeJS.ErrnoException).code } satisfies GuardRefusal);
      done();
    }
  });
  port.unref();
}
