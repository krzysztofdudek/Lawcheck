import { accessSync, constants } from 'node:fs';
import { codeOf, fileUnwritable, stoppedBy } from './core/report/errors.js';
import type { ErrorItem } from './core/report/shapes.js';
import { safeJson, safeText } from './core/text/escapes.js';
import { hiddenJson, hide } from './keys.js';
import { renderBailOut, renderErrors } from './output/errors.js';

// How long a process whose run is over may take to end by itself, when something Lawcheck did not start holds it, such as a module of NODE_OPTIONS with a timer; and how long a run that a signal ends waits for the readers of its last words. A shorter time would call process.exit, which can wait forever, on a busy machine where the end of a killed git takes longer, and would cut what such a module sends or writes at the end.
const LEAVE_MS = 1_000;
const SHELL = '/bin/sh';

// The threads of a run that ends for its memory still take more while process.exit waits for them, by a hundred megabytes in 15 ms, and in a small container the system then killed the run after it had printed its error. A new program in the place of this one ends the threads at once. Windows has no such call, and there the threads end as for any other run.
function leaveAtOnce(code: number): void {
  if (process.platform === 'win32') return;
  try {
    // Node aborts, with a stack trace and another exit code, when the program cannot be started.
    accessSync(SHELL, constants.X_OK);
    // Node takes its mark off a shared pipe only when it exits itself, and the next program that writes there would fail with EAGAIN.
    for (const stream of [process.stdout, process.stderr]) Reflect.get(stream, '_handle')?.setBlocking?.(true);
    process.execve?.(SHELL, ['sh', '-c', `exit ${code}`], {});
  } catch {
    // Without a shell, or without the permission to start one, the run ends as any other does.
  }
}

// macOS reports a write to a pipe whose reader closed as ENOTCONN, as well as EPIPE.
export function readerGone(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'EPIPE' || code === 'ENOTCONN';
}

// Bytes that a reader has not taken hold the process for as long as that reader likes, and Node has no public call that gives up on them: destroy() of a standard stream leaves its handle open. A run that leaves waits for no reader, so it closes the handle, and what was not taken is lost, as it is when process.exit ends the process.
function letGo(stream: NodeJS.WriteStream): void {
  if (stream.writableLength === 0) return;
  stream.on('error', () => undefined);
  Reflect.get(stream, '_handle')?.close?.();
}

export interface Started {
  json: boolean;
  tap: boolean;
  command: string | null;
  endWorker: () => Promise<unknown>;
}

export class RunEnding {
  private isLeaving = false;
  private isWriting = false;
  private stopped = false;
  private outOfMemory = false;
  private unwritten = 0;
  private ended: number | null = null;

  constructor(private readonly started: Started) {}

  get writing(): boolean {
    return this.isWriting;
  }

  get leaving(): boolean {
    return this.isLeaving;
  }

  // Outside Windows Node writes to a pipe without waiting for its reader, and what that reader has not taken is lost when the process exits. So a run exits only once its standard error has taken every line passed on to it. A run that fail() ends does not wait: its worker still runs, and could print without end.
  passOn(text: string): void {
    this.unwritten++;
    process.stderr.write(text, () => {
      this.unwritten--;
      if (this.unwritten === 0 && this.ended !== null) this.exit(this.ended);
    });
  }

  // A limit that the command met first, such as a parser whose own memory is full, ends the run as the watches would, and waits for no reader of standard error.
  finish({ stdout, code, limit }: { stdout: Uint8Array; code: number; limit: boolean }): void {
    if (this.stopped) return;
    if (limit) this.stopped = true;
    this.writeOut(stdout, code);
  }

  private writeOut(bytes: Uint8Array | string, code: number): void {
    this.isWriting = true;
    process.stdout.on('error', () => undefined);
    process.stdout.write(bytes, (error) => {
      if (this.isLeaving) return;
      if (!error || readerGone(error)) return this.end(code);
      const cause = codeOf(error) ?? 'an error';
      const { code: lost, message } = fileUnwritable(null, { message: `standard output cannot be written (${cause}), so the result is lost` });
      process.stderr.write(`error[${lost}]  ${message}\n`, () => this.exit(2));
    });
  }

  // The first ending wins. While its error waits for a slow reader the command goes on, and what comes of it, a result or a crash, would stand beside that error or cut it off.
  fail(item: ErrorItem): void {
    if (this.stopped) return;
    this.stopWith(item);
  }

  private stopWith(item: ErrorItem): void {
    this.stopped = true;
    this.outOfMemory = item.code === 'memory-too-large';
    if (this.isWriting) {
      process.stderr.write(safeText(`error[${item.code}]  ${hide(item.message)}\n`), () => this.exit(2));
      return;
    }
    const { json, tap, command } = this.started;
    const text = tap ? renderBailOut([item], hide) : renderErrors([item], { json, hide, command });
    this.writeOut(json ? safeJson(hiddenJson(text)) : safeText(text), 2);
  }

  signalled(signal: string): void {
    // The code of a run that leaves is settled, so a line that says a signal stopped it would be false.
    if (this.isLeaving) return;
    // The result is written whole, so its code stands; only lines that rules printed are left behind.
    if (this.ended !== null) return this.exit(this.ended);
    this.stopWith(stoppedBy(signal));
    // A caller that reads neither stream never takes the message, and whoever sent the signal wants the run gone.
    setTimeout(() => this.exit(2), LEAVE_MS).unref();
  }

  private end(code: number): void {
    if (this.unwritten === 0 || this.stopped) return this.exit(code);
    this.ended = code;
  }

  // process.exit ends the background threads of V8 before it lets go of the heap. A thread that is compiling code of the main thread and needs memory waits for the main thread to collect its heap, the main thread waits for the thread, and the process never ends; a large result makes it likely, since its bytes count as memory of the main thread. A process that runs out of work lets go of the heap first, which frees such a thread. So the run ends its worker, which is the last thing that holds the process, and leaves the end to Node.
  private exit(code: number): void {
    if (this.isLeaving) return;
    this.isLeaving = true;
    if (this.outOfMemory) leaveAtOnce(code);
    process.exitCode = code;
    // A thread inside a call of the system that does not return, such as a read from a network drive that is gone, never ends, and process.exit would wait for it too.
    const stuck = setTimeout(() => leaveAtOnce(code), LEAVE_MS);
    void this.started.endWorker().then(() => {
      clearTimeout(stuck);
      this.leave(code);
    });
  }

  private leave(code: number): void {
    letGo(process.stdout);
    letGo(process.stderr);
    setTimeout(() => process.exit(code), LEAVE_MS).unref();
  }
}
