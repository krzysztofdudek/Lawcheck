import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { mkdtempSync, readdirSync, rm, rmSync } from 'node:fs';
import { join } from 'node:path';
import { variableOf } from './find-program.js';
import type { Env } from './find-program.js';
import { PROCESS_TABLE } from './process-table.js';
import { powershell, withTemp } from './start-program.js';

// The longest the guard waits for a list of its own: a PowerShell that hangs would keep the guard, and the folders it is to remove, for ever.
const LIST_MS = 10_000;
const SHELL_FOLDER = /^lawcheck-guard-(\d+)-/;

interface Waiting {
  since: number;
  done: (list: string | null) => void;
}

// The guard's lists of the processes of Windows. There a program left by one that has ended can be found only through the list of processes, and PowerShell takes seconds to start on a busy machine. While a group is registered, or once the tool has said it starts programs, one PowerShell keeps that list fresh, so the guard ends the tree from a list begun after the kill without starting another PowerShell.
export class ProcessLists {
  latest = '';
  private kept = false;
  private watcher: ChildProcess | null = null;
  private listed = false;
  private onListed: (() => void) | null = null;
  // A list is printed after its snapshot ends, so one that comes after the kill may show the processes as they were before it; each list starts with the time its snapshot began, and the guard ends a tree only from a list begun once it knew of the kill.
  private readonly waiting: Waiting[] = [];
  // PowerShell writes the test files of its script policy into its temporary directory while it starts, and the guard's PowerShell may still be starting when the run that set that directory has ended. So it gets a folder of its own under LOCALAPPDATA, where it keeps its other startup data anyway, and the guard removes that folder when it ends, with whatever a PowerShell stopped while starting left there. A guard that is killed, or ends by an error, removes nothing, so the folder's name holds the guard's id, and a later guard removes the folders of guards that no longer run.
  private shellFolder: string | null | undefined;

  constructor(private readonly env: Env) {}

  // Called once the guard has found the tool gone. A list printed after that may show a stranger that took a root's id after the kill, which as the earlier list would pass for the root, and the guard would end that stranger and what it made.
  keepLatest(): void {
    this.kept = true;
  }

  watch(): void {
    if (process.platform !== 'win32' || this.watcher !== null) return;
    const script = `while ($true) { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); ${PROCESS_TABLE}; '--'; Start-Sleep -Milliseconds 250 }`;
    const options: SpawnOptions = { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: this.shellEnv() };
    this.watcher = spawn(powershell(this.env), ['-NoProfile', '-NonInteractive', '-Command', script], options);
    const current = this.watcher;
    const gone = () => {
      if (this.watcher !== current) return;
      for (const next of this.waiting.splice(0)) next.done(null);
    };
    current.on('error', gone);
    current.on('close', gone);
    let partial = '';
    current.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
      partial += chunk;
      const end = partial.lastIndexOf('\n--');
      if (end < 0) return;
      const start = partial.lastIndexOf('\n--', end - 1);
      const printed = partial.slice(start < 0 ? 0 : start + 3, end);
      partial = partial.slice(end + 3);
      this.take(printed);
    });
  }

  private take(printed: string): void {
    const [begun, ...rows] = printed.trimStart().split('\n');
    const list = rows.join('\n');
    if (!this.kept) this.latest = list;
    this.listed = true;
    this.onListed?.();
    const takenAt = Number(begun);
    for (const next of this.waiting.filter((waiting) => takenAt >= waiting.since)) {
      this.waiting.splice(this.waiting.indexOf(next), 1);
      next.done(list);
    }
  }

  // PowerShell writes test files to the temporary directory while it starts and removes them once started, so the watcher is ended only after its first list, or after 10 seconds.
  stop(then: () => void = () => undefined): void {
    const current = this.watcher;
    if (current === null || this.listed || current.exitCode !== null) {
      current?.kill();
      this.forgetWatcher();
      then();
      return;
    }
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      current.kill();
      if (this.watcher === current) this.forgetWatcher();
      then();
    };
    this.onListed = end;
    current.on('exit', end);
    setTimeout(end, 10_000).unref();
  }

  private forgetWatcher(): void {
    this.watcher = null;
    this.listed = false;
  }

  async begunSince(learned: number): Promise<string> {
    return (await this.listSince(learned, LIST_MS)) ?? this.listNow();
  }

  // Windows gives an ended process's id to a new one soon, so a process is killed from the list only when a list made after the tool's end still shows that id made at the same time.
  private listSince(since: number, ms: number): Promise<string | null> {
    if (this.watcher === null || this.watcher.exitCode !== null) return Promise.resolve(null);
    return new Promise((done) => {
      const waiting: Waiting = {
        since,
        done: (list) => {
          clearTimeout(timer);
          done(list);
        },
      };
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(waiting), 1);
        done(null);
      }, ms);
      this.waiting.push(waiting);
    });
  }

  private listNow(): string {
    const options = { encoding: 'utf8', windowsHide: true, timeout: LIST_MS, killSignal: 'SIGKILL', env: this.shellEnv() } as const;
    const listed = spawnSync(powershell(this.env), ['-NoProfile', '-NonInteractive', '-Command', PROCESS_TABLE], options);
    return listed.error === undefined ? (listed.stdout ?? '') : '';
  }

  private shellEnv(): Env | undefined {
    if (this.shellFolder === undefined) this.shellFolder = this.makeShellFolder();
    return this.shellFolder === null ? undefined : withTemp(this.env, this.shellFolder);
  }

  private makeShellFolder(): string | null {
    const local = variableOf(this.env, 'LOCALAPPDATA');
    if (local === undefined) return null;
    try {
      const temp = join(local, 'Temp');
      removeLeft(temp);
      return mkdtempSync(join(temp, `lawcheck-guard-${process.pid}-`));
    } catch {
      // A folder of its own only keeps the shell's leftovers apart from other programs', and the shell runs without it.
      return null;
    }
  }

  removeShellFolder(): void {
    if (typeof this.shellFolder === 'string') rmSync(this.shellFolder, { recursive: true, force: true, maxRetries: 10 });
  }
}

function removeLeft(temp: string): void {
  let names: string[];
  try {
    names = readdirSync(temp);
  } catch {
    // Removing what earlier runs left is tidying only, and the shell must start even where the folder cannot be listed.
    return;
  }
  for (const name of names) {
    const owner = SHELL_FOLDER.exec(name);
    if (owner === null) continue;
    const pid = Number(owner[1]);
    // A folder with this guard's id was left by an earlier guard that held it, since this guard makes its own after this.
    if (pid === process.pid || !runs(pid)) rm(join(temp, name), { recursive: true, force: true, maxRetries: 10 }, () => undefined);
  }
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
