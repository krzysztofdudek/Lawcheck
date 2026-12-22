import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { CannotRun } from './repositories.ts';

export interface Measured {
  code: number | null;
  // True for a run that was ended because it passed the time it was given.
  late: boolean;
  stdout: string;
  stderr: string;
  wallMs: number;
  // User and system time of the program and of every program it started and waited for.
  cpuMs: number;
  // The most memory one process of each kind held, in bytes.
  peaks: Record<string, number>;
  // The most that all processes of the run held at one moment, in bytes.
  together: number;
  starts: Record<string, number>;
}

export interface Command {
  argv: string[];
  cwd: string;
  limitMs: number;
}

const COUNTER = fileURLToPath(new URL('./count-starts.cjs', import.meta.url));
const LOOK_MS = 20;
// A CI service sets variables that choose the base of a check, and each run here names its own.
const DROPPED = /^(LAWCHECK_|GITHUB_|CI$|CI_|NODE_OPTIONS$|NODE_TEST_CONTEXT$)/;
// The shell waits for the program, so its own count of its children's time is exact however short they lived.
const TIMED = '"$@"; code=$?; times >&3; exit $code';

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    // The process ended between the look at its parent and this one.
    return '';
  }
}

function childrenOf(pid: number): number[] {
  const tasks = `/proc/${pid}/task`;
  let threads: string[] = [];
  try {
    threads = readdirSync(tasks);
  } catch {
    // The process ended, and its children belong to another one now.
  }
  return threads.flatMap((thread) => readText(`${tasks}/${thread}/children`).split(' ').filter((id) => id !== '').map(Number));
}

const commandOf = (pid: number) => readText(`/proc/${pid}/cmdline`);

function kindOf(command: string): string {
  const words = command.split('\0');
  const script = words.slice(1).find((word) => /\.[cm]?js$/.test(word) && !word.startsWith('-') && word !== COUNTER);
  return basename(script ?? words[0] ?? '').replace(/\.[cm]?js$/, '');
}

function kilobytes(status: string, field: string): number {
  return Number(new RegExp(`^${field}:\\s+(\\d+) kB`, 'm').exec(status)?.[1] ?? 0) * 1024;
}

// The kernel keeps the highest memory of each process itself (VmHWM), so a look misses only what a process gained after the last one.
class Memory {
  readonly peaks: Record<string, number> = {};
  together = 0;

  look(shell: number): void {
    let now = 0;
    const waiting = childrenOf(shell).map((pid) => ({ pid, parent: '' }));
    while (waiting.length > 0) {
      const { pid, parent } = waiting.pop()!;
      const command = commandOf(pid);
      // Until a new process has become its own program it shares the memory of its parent, and /proc shows that memory for both.
      if (command === '' || command === parent) continue;
      const status = readText(`/proc/${pid}/status`);
      now += kilobytes(status, 'VmRSS');
      const kind = kindOf(command);
      this.peaks[kind] = Math.max(this.peaks[kind] ?? 0, kilobytes(status, 'VmHWM'));
      waiting.push(...childrenOf(pid).map((child) => ({ pid: child, parent: command })));
    }
    this.together = Math.max(this.together, now);
  }
}

function collect(stream: Readable): () => string {
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  return () => Buffer.concat(chunks).toString('utf8');
}

// The second line of times is the time of the children: 1m2.345s 0m0.678s.
export function childTime(times: string): number {
  const spans = [...(times.split('\n')[1] ?? '').matchAll(/(\d+)m([\d.]+)s/g)];
  return Math.round(spans.reduce((sum, [, minutes, seconds]) => sum + Number(minutes) * 60_000 + Number(seconds) * 1000, 0));
}

function startsIn(file: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line === '') continue;
    const name = basename(line.split(' ')[0]!);
    out[name] = (out[name] ?? 0) + 1;
  }
  return out;
}

function end(child: ChildProcess): void {
  try {
    process.kill(-child.pid!, 'SIGKILL');
  } catch {
    // It ended by itself at the same moment.
  }
}

export async function measure({ argv, cwd, limitMs }: Command): Promise<Measured> {
  if (process.platform !== 'linux') throw new CannotRun('the memory of each process is read from /proc, so the measurement needs Linux');
  const folder = mkdtempSync(join(tmpdir(), 'beside-run-'));
  const starts = join(folder, 'starts');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !DROPPED.test(name)));
  const began = performance.now();
  const child = spawn('bash', ['-c', TIMED, 'beside', ...argv], {
    cwd,
    env: { ...env, NODE_OPTIONS: `--require ${JSON.stringify(COUNTER)}`, BESIDE_STARTS: starts },
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    detached: true,
  });
  const [stdout, stderr, times] = child.stdio.slice(1).map((stream) => collect(stream as Readable));
  const memory = new Memory();
  const looks = setInterval(() => memory.look(child.pid!), LOOK_MS);
  let late = false;
  const limit = setTimeout(() => {
    late = true;
    end(child);
  }, limitMs);
  const code = await new Promise<number | null>((settle, fail) => {
    child.once('error', fail);
    child.once('close', settle);
  });
  const wallMs = Math.round(performance.now() - began);
  clearInterval(looks);
  clearTimeout(limit);
  const measured = { code, late, stdout: stdout!(), stderr: stderr!(), wallMs, cpuMs: childTime(times!()), peaks: memory.peaks, together: memory.together, starts: startsIn(starts) };
  rmSync(folder, { recursive: true, force: true });
  return measured;
}
