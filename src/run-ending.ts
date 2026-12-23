import { codeOf, fileUnwritable, stoppedBy } from './core/report/errors.js';
import type { ErrorItem } from './core/report/shapes.js';
import { safeJson, safeText } from './core/text/escapes.js';
import { hiddenJson, hide } from './keys.js';
import { renderErrors } from './output/errors.js';

const WORKER_END_MS = 1_000;

// The threads of a run that ends for its memory still take more while process.exit waits for them, by a hundred megabytes in 15 ms, and in a small container the system then killed the run after it had printed its error. A new program in the place of this one ends the threads at once. Windows has no such call, and there the threads end as for any other run.
function leaveAtOnce(code: number): void {
  try {
    if (process.platform !== 'win32') process.execve?.('/bin/sh', ['sh', '-c', `exit ${code}`], {});
  } catch {
    // Without a shell the run ends as any other does.
  }
}

// macOS reports a write to a pipe whose reader closed as ENOTCONN, as well as EPIPE.
export function readerGone(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'EPIPE' || code === 'ENOTCONN';
}

export interface Started {
  json: boolean;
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

  // Outside Windows Node writes to a pipe without waiting for its reader, and what that reader has not taken is lost when the process exits. So a run exits only once its standard error has taken every line passed on to it. A run that fail() ends does not wait: its worker still runs, and would write a second result with another code.
  passOn(text: string): void {
    this.unwritten++;
    process.stderr.write(text, () => {
      this.unwritten--;
      if (this.unwritten === 0 && this.ended !== null) this.exit(this.ended);
    });
  }

  writeOut(bytes: Uint8Array | string, code: number): void {
    this.isWriting = true;
    process.stdout.on('error', () => undefined);
    process.stdout.write(bytes, (error) => {
      if (!error || readerGone(error)) return this.end(code);
      const cause = codeOf(error) ?? 'an error';
      const { code: lost, message } = fileUnwritable(null, { message: `standard output cannot be written (${cause}), so the result is lost` });
      process.stderr.write(`error[${lost}]  ${message}\n`, () => this.exit(2));
    });
  }

  fail(item: ErrorItem): void {
    this.stopped = true;
    this.outOfMemory = item.code === 'memory-too-large';
    if (this.isWriting) {
      process.stderr.write(safeText(`error[${item.code}]  ${hide(item.message)}\n`), () => this.exit(2));
      return;
    }
    const { json, command } = this.started;
    const text = renderErrors([item], { json, hide, command });
    this.writeOut(json ? safeJson(hiddenJson(text)) : safeText(text), 2);
  }

  signalled(signal: string): void {
    // The result is written whole, so its code stands; only lines that rules printed are left behind.
    if (this.ended !== null) return this.exit(this.ended);
    this.fail(stoppedBy(signal));
  }

  private end(code: number): void {
    if (this.unwritten === 0 || this.stopped) return this.exit(code);
    this.ended = code;
  }

  // process.exit joins the command's worker from inside native code, and a worker with a large heap takes that long to end; a compile of V8 in the background that waits meanwhile for the main thread to collect its heap then waits forever, and the process never exits (seen on Node 24.22 after a result of 8 MB). So the worker ends first, while the main thread still answers V8, and process.exit has nothing left to join.
  private exit(code: number): void {
    if (this.isLeaving) return;
    this.isLeaving = true;
    if (this.outOfMemory) leaveAtOnce(code);
    setTimeout(() => process.exit(code), WORKER_END_MS);
    void this.started.endWorker().then(() => process.exit(code));
  }
}
