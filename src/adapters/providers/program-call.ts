import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Asked } from '../../core/review/provider.js';
import type { Env } from '../processes/find-program.js';
import type { Lifetime } from '../processes/lifetime.js';
import { processesMarked } from '../processes/marked-processes.js';
import { startProgram } from '../processes/start-program.js';
import type { PipedProgram } from '../processes/start-program.js';
import type { SettingPlaces } from '../../core/report/next-steps.js';
import { MAX_REPLY_BYTES } from './http.js';
import { noAnswerInTime } from './program-answer.js';
import type { Ended } from './program-answer.js';

const KILL_AFTER_MS = 5000;
const CLOSE_GRACE_MS = 2000;
const STDERR_KEPT = 64 * 1024;

// A process that left the program's group is found by this variable, which it inherited.
const CALL_VARIABLE = 'LAWCHECK_REVIEW_CALL';

export interface ProgramCall {
  name: string;
  binary: string;
  args: (aside: string | null) => string[];
  files?: Record<string, string>;
  workFiles?: Record<string, string>;
  prompt: string;
  env: Env;
  read: (ended: Ended) => Asked;
  // Sees each line of standard output as it comes; a failure it returns ends the program at once.
  watch?: (line: string) => Asked | null;
  // The time this call may take, which after an earlier call is less than the limit a failure names.
  limitMs: number;
  timeoutSeconds: number;
  from?: SettingPlaces;
}

type Failed = Extract<Asked, { failure: string }>;

interface Folders {
  work: string;
  aside: string | null;
}

function callFiles(folder: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  }
}

function foldersOf({ name, files, workFiles }: ProgramCall, lifetime: Lifetime): Folders | Failed {
  const made: string[] = [];
  try {
    const work = lifetime.guardedFolder(`lawcheck-${name}-`);
    made.push(work);
    callFiles(work, workFiles ?? {});
    if (files === undefined) return { work, aside: null };
    const aside = lifetime.guardedFolder(`lawcheck-${name}-aside-`);
    made.push(aside);
    callFiles(aside, files);
    return { work, aside };
  } catch (error) {
    for (const folder of made) lifetime.releaseFolder(folder);
    return {
      failure: `a folder for ${name} cannot be made in ${tmpdir()} (${(error as NodeJS.ErrnoException).code ?? 'the system gave no error code'})`,
      resend: false,
      fix: 'set TMPDIR (TEMP on Windows) to a folder that exists and can be written',
    };
  }
}

class RunningCall {
  private readonly mark = randomUUID();
  private readonly started = Date.now();
  private readonly child: PipedProgram;
  private readonly timer: NodeJS.Timeout;
  private killTimer: NodeJS.Timeout | undefined;
  private graceTimer: NodeJS.Timeout | undefined;
  private out: Buffer[] = [];
  private outBytes = 0;
  private tooLarge = false;
  private stderr = '';
  private exited: Pick<Ended, 'code' | 'signal'> | null = null;
  private startError: string | null = null;
  private closed = false;
  private cleaned = false;
  private settled = false;
  private stopped: Asked | null = null;
  private unread = Buffer.alloc(0);

  constructor(
    private readonly call: ProgramCall,
    private readonly folders: Folders,
    private readonly lifetime: Lifetime,
    private readonly resolve: (asked: Asked) => void,
  ) {
    const env = { ...call.env, [CALL_VARIABLE]: this.mark };
    const { work, aside } = folders;
    const child = startProgram(call.binary, call.args(aside), { cwd: work, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child as PipedProgram;
    if (this.child.pid !== undefined) lifetime.watchGroup(this.child.pid, this.started, () => this.running());
    this.timer = setTimeout(() => this.outOfTime(), call.limitMs);
    this.listen();
    this.child.stdin.end(call.prompt);
  }

  private listen(): void {
    const { child } = this;
    child.stdout.on('data', (chunk: Buffer) => this.take(chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (this.stderr = (this.stderr + chunk).slice(-STDERR_KEPT)));
    child.stdin.on('error', () => undefined);
    child.on('error', (error) => {
      this.startError = error.message;
      this.exited ??= { code: null, signal: null };
      this.closed = true;
      this.finish();
    });
    child.on('exit', (code, signal) => {
      this.exited = { code, signal };
      if (child.pid !== undefined) this.lifetime.programEnded(child.pid, this.started);
      if (this.settled) return;
      if (this.closed) return this.finish();
      this.graceTimer ??= setTimeout(() => this.finish(), CLOSE_GRACE_MS);
    });
    child.on('close', () => {
      this.closed = true;
      if (this.exited !== null && !this.settled) this.finish();
    });
  }

  private running(): boolean {
    return this.exited === null;
  }

  private take(chunk: Buffer): void {
    if (this.tooLarge) return;
    this.outBytes += chunk.byteLength;
    if (this.outBytes <= MAX_REPLY_BYTES) {
      this.out.push(chunk);
      this.watch(chunk);
      return;
    }
    this.tooLarge = true;
    this.out = [];
    this.kill('SIGKILL');
  }

  private watch(chunk: Buffer): void {
    const { watch } = this.call;
    if (watch === undefined || this.stopped !== null) return;
    // A line is cut only at its newline, which no character of several bytes holds, so each is decoded whole.
    this.unread = Buffer.concat([this.unread, chunk]);
    for (let at = this.unread.indexOf('\n'); at >= 0; at = this.unread.indexOf('\n')) {
      const stop = watch(this.unread.toString('utf8', 0, at));
      this.unread = this.unread.subarray(at + 1);
      if (stop === null) continue;
      this.stop(stop, 'SIGKILL');
      return;
    }
  }

  private outOfTime(): void {
    if (!this.running()) return this.finish();
    this.stop(noAnswerInTime(this.call.name, this.call.timeoutSeconds, this.call.from), 'SIGTERM');
  }

  // The call is answered only once the program has ended: the run may end with its answer, and Windows keeps the folders of a program that still runs.
  private stop(asked: Asked, signal: NodeJS.Signals): void {
    this.stopped = asked;
    clearTimeout(this.timer);
    this.kill(signal);
    this.killTimer = setTimeout(() => {
      this.kill('SIGKILL');
      this.finish();
    }, KILL_AFTER_MS);
  }

  private kill(signal: NodeJS.Signals): void {
    if (this.child.pid !== undefined) this.lifetime.killGroup(this.child.pid, signal, this.running());
  }

  private finish(): void {
    this.cleanUp();
    this.settle(this.stopped ?? this.outcome());
  }

  private settle(asked: Asked): void {
    if (this.settled) return;
    this.settled = true;
    this.resolve(asked);
  }

  private outcome(): Asked {
    const { name, binary, read } = this.call;
    if (this.startError !== null) {
      return { failure: `${name} cannot be started: ${this.startError}`, resend: false, fix: `install ${name}, or put the folder that holds it on PATH` };
    }
    if (this.tooLarge) {
      return {
        failure: `${name} wrote more than ${MAX_REPLY_BYTES / 1024 / 1024} MiB on standard output, so its answer is not read`,
        resend: false,
        fix: `check that the program ${binary} is ${name}`,
      };
    }
    const { code, signal } = this.exited ?? { code: null, signal: null };
    return read({ code, signal, stdout: Buffer.concat(this.out).toString('utf8'), stderr: this.stderr });
  }

  private cleanUp(): void {
    if (this.cleaned) return;
    this.cleaned = true;
    clearTimeout(this.timer);
    clearTimeout(this.killTimer);
    clearTimeout(this.graceTimer);
    for (const escaped of processesMarked(`${CALL_VARIABLE}=${this.mark}`)) {
      try {
        process.kill(escaped, 'SIGKILL');
      } catch {
        // The process has already ended.
      }
    }
    const { child, folders, lifetime } = this;
    if (child.pid !== undefined) lifetime.releaseGroup(child.pid, this.running(), this.started);
    child.stdout.destroy();
    child.stderr.destroy();
    this.release(folders.work);
    if (folders.aside !== null) this.release(folders.aside);
  }

  private release(folder: string): void {
    try {
      this.lifetime.releaseFolder(folder);
    } catch {
      // Windows keeps the working folder of a process that still runs; the guard removes it when the tool ends.
    }
  }
}

export function callProgram(call: ProgramCall, lifetime: Lifetime): Promise<Asked> {
  return new Promise((resolve) => {
    const folders = foldersOf(call, lifetime);
    if ('failure' in folders) resolve(folders);
    else new RunningCall(call, folders, lifetime, resolve);
  });
}
