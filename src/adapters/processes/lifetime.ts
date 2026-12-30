import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MessagePort } from 'node:worker_threads';
import { guardLine } from '../../protocol/guard-lines.js';
import { killGroup, killTree } from './end-program.js';
import type { Env } from './find-program.js';
import { GuardOfMainThread, GuardProcess } from './guard-process.js';
import type { GuardLink } from './guard-process.js';

interface Group {
  pid: number;
  started: number | undefined;
  running: () => boolean;
}

// What the run started or made and must not leave behind. The run ends it when it exits; a signal ends the command's thread without that, and SIGKILL the whole tool, so the guard is told of everything here and ends it then.
export class Lifetime {
  private readonly runners = new Set<ChildProcess>();
  // One entry per call: Windows may give the id of a call's program, once it has ended, to the program of the next call before the first call is released.
  private readonly groups: Group[] = [];
  private readonly folders = new Set<string>();
  private listing = false;
  private guard: GuardLink = new GuardProcess();

  constructor(private readonly env: Env) {}

  guardThroughMainThread(port: MessagePort, written: SharedArrayBuffer): void {
    this.guard = new GuardOfMainThread(port, written);
  }

  // On Windows the guard finds what a program started only in PowerShell's list of processes, and PowerShell takes seconds to start on a busy machine, so the guard starts its list as soon as the tool is about to call a program; a call does not wait for it, since reviewer.timeout bounds the whole call, and the guard ends a killed tool's tree from a list begun after the kill. PowerShell makes a missing temporary directory, and without one no program starts, as a call's folder is made there, so the list is then not started.
  startListing(): void {
    if (process.platform !== 'win32' || this.listing || !existsSync(tmpdir())) return;
    this.listing = true;
    this.guard.tell(guardLine({ about: 'listing' }), true);
  }

  watchRunner(child: ChildProcess): void {
    if (child.pid === undefined) return;
    this.runners.add(child);
    this.guard.tell(guardLine({ about: 'runner', adding: true, pid: child.pid }), true);
    // Windows may give the id of a runner that ended by itself to a stranger, which the guard would take for the runner.
    if (process.platform === 'win32') child.once('exit', () => this.forgetRunner(child));
  }

  releaseRunner(child: ChildProcess): void {
    this.forgetRunner(child);
    child.kill('SIGKILL');
  }

  private forgetRunner(child: ChildProcess): void {
    if (this.runners.delete(child)) this.guard.tell(guardLine({ about: 'runner', adding: false, pid: child.pid! }), false);
  }

  // started is the time just before the program was started, which the guard takes as a time before the program was made.
  watchGroup(pid: number, started?: number, running: () => boolean = () => true): void {
    this.groups.push({ pid, started, running });
    // A tool killed before the guard looks at it again still shows by this time that it ran when the program had started.
    const alive = process.platform === 'win32' ? guardLine({ about: 'alive', at: Date.now() }) : '';
    this.guard.tell(guardLine({ about: 'group', adding: true, pid, started }) + alive, true);
  }

  killGroup(pid: number, signal: NodeJS.Signals, running = true): boolean {
    return killGroup(this.env, pid, signal, running);
  }

  // Outside Windows a group keeps its number while any process of it lives, and the system gives a free number again only after it has gone through the others, so at the moment the tool sees the program end the number is still the group's: the group is ended then, for what the program left in it, and the guard forgets it.
  // On Windows the id is the program's until Node closes its handle to the program, which it does only after the listeners of the program's exit return. A caller calls this in such a listener, so the guard is told of the end before the id can be a stranger's, unless a signal or a limit stops the run: Node then closes the handle with no listener run. It keeps the group until the call is over, as a tool killed before that still leaves what the program had started.
  programEnded(pid: number, started?: number): void {
    if (process.platform === 'win32') {
      if (this.groupAt(pid, started) >= 0) this.guard.tell(guardLine({ about: 'end', pid, started, at: Date.now() }), false);
      return;
    }
    killTree(this.env, pid, 'SIGKILL');
    this.forgetGroup(pid, started);
  }

  releaseGroup(pid: number, running = true, started?: number): void {
    this.killGroup(pid, 'SIGKILL', running);
    this.forgetGroup(pid, started);
  }

  private forgetGroup(pid: number, started?: number): void {
    const at = this.groupAt(pid, started);
    if (at < 0) return;
    this.groups.splice(at, 1);
    this.guard.tell(guardLine({ about: 'group', adding: false, pid, started }), false);
  }

  private groupAt(pid: number, started: number | undefined): number {
    return this.groups.findIndex((group) => group.pid === pid && group.started === started);
  }

  // A folder made before the guard knows of it outlives a tool killed by SIGKILL in between, so the guard learns its name first and the folder is made after.
  guardedFolder(prefix: string, parent = tmpdir()): string {
    for (let tries = 1; ; tries++) {
      const path = join(parent, `${prefix}${randomBytes(6).toString('hex')}`);
      this.watchFolder(path);
      try {
        mkdirSync(path, { mode: 0o700 });
        return path;
      } catch (error) {
        this.forgetFolder(path);
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || tries === 10) throw error;
      }
    }
  }

  releaseFolder(path: string): void {
    removeFolder(path);
    this.forgetFolder(path);
  }

  private watchFolder(path: string): void {
    if (/[\r\n]/.test(path)) return;
    this.folders.add(path);
    this.guard.tell(guardLine({ about: 'folder', adding: true, path }), true);
  }

  private forgetFolder(path: string): void {
    if (this.folders.delete(path)) this.guard.tell(guardLine({ about: 'folder', adding: false, path }), false);
  }

  endAll(): void {
    for (const child of this.runners) child.kill('SIGKILL');
    for (const { pid, running } of this.groups) this.killGroup(pid, 'SIGKILL', running());
    for (const path of this.folders) {
      try {
        removeFolder(path);
      } catch {
        // One folder that cannot be removed must not keep the others; the guard tries it again when the tool has ended.
      }
    }
  }
}

function removeFolder(path: string): void {
  rmSync(path, { recursive: true, force: true, maxRetries: 10 });
}
