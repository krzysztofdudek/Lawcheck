import { devNull } from 'node:os';
import type { MessagePort } from 'node:worker_threads';
import { thenCheck } from '../../core/report/next-steps.js';
import { nameOf } from '../../core/text/names.js';
import type { GitReply, GitRequest } from '../../protocol/git-requests.js';
import type { StepRecord } from '../machine/step-record.js';
import { findProgram } from '../processes/find-program.js';
import type { Env } from '../processes/find-program.js';
import type { Lifetime } from '../processes/lifetime.js';
import { runAndWait } from '../processes/run-program.js';
import { askMainThread } from './channel.js';
import { NoGit, GitFailed } from '../../core/doors/git.js';

export interface GitResult {
  status: number;
  stdout: Buffer;
  stderr: Buffer;
}

const loose = new TextDecoder('utf-8', { ignoreBOM: true });

export function outputText(output: Uint8Array): string {
  return loose.decode(output);
}

export function firstPrinted(result: GitResult): string {
  const text = outputText(result.stderr.length > 0 ? result.stderr : result.stdout);
  return text.split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
}

export function failure(args: string[], result: GitResult): GitFailed {
  return new GitFailed(`git ${args.join(' ')} exited with ${result.status}: ${firstPrinted(result)}`, result.status, firstPrinted(result));
}

export function entriesZ(output: Buffer): Buffer[] {
  const entries: Buffer[] = [];
  let start = 0;
  for (let end = output.indexOf(0); end >= 0; end = output.indexOf(0, start)) {
    if (end > start) entries.push(output.subarray(start, end));
    start = end + 1;
  }
  return entries;
}

export function splitZ(output: Buffer): string[] {
  return entriesZ(output).map(nameOf);
}

function bufferOver(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// git by its path on PATH, so no relative entry and no current folder can put the repository's own git in its place; Windows starts git.exe alone.
function findGit(env: Env): string | null {
  const others = Object.entries(env).filter(([name]) => name.toUpperCase() !== 'PATHEXT');
  return findProgram('git', { ...Object.fromEntries(others), PATHEXT: '.EXE' });
}

// Codes by which the system refuses to start a program at all, so git never ran.
const NOT_STARTED = ['E2BIG', 'ENAMETOOLONG', 'EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM', 'ENOEXEC', 'ETXTBSY'];

function notStarted(code: string): NoGit {
  // Windows names the refusal of a command line that is too long ENAMETOOLONG.
  const why = code === 'E2BIG' || code === 'ENAMETOOLONG' ? `; ${code} means that an argument such as --base, or the environment, is too long` : '';
  const step = thenCheck('run git --version here to see whether the system starts it');
  return new NoGit(`git cannot be started (${code})`, `${step} again${why}`);
}

function refusalOf(args: string[], { code, message }: NonNullable<GitReply['error']>): Error {
  if (code === 'ENOENT' || code === 'EACCES') return new NoGit(`git cannot be started: ${message}`);
  if (code !== null && NOT_STARTED.includes(code)) return notStarted(code);
  return new GitFailed(`git ${args[0]} failed: ${message}`);
}

export class Git {
  private program: string | null | undefined;
  private readonly filters = new Map<string, string[]>();
  private start: (request: GitRequest) => GitReply = runAndWait;

  constructor(
    private readonly env: Env,
    private readonly record: StepRecord,
    readonly lifetime: Lifetime,
  ) {}

  // In the worker git runs in the main thread, which can end it at a signal; the worker waits for its reply as a synchronous call would.
  throughMainThread(port: MessagePort, flag: SharedArrayBuffer): void {
    const cell = new Int32Array(flag);
    this.start = (request) => askMainThread(port, cell, request);
  }

  run(root: string, args: string[], extra: Env = {}, input?: Buffer): GitResult {
    const program = this.located();
    this.record.step(`running git ${args.join(' ')}`);
    const result = this.start({ program, root, args, env: { ...this.startsNothing(root), ...extra }, input });
    if (result.error) throw refusalOf(args, result.error);
    if (result.status === null) throw new GitFailed(`git ${args[0]} ended by the signal ${result.signal}`);
    return { status: result.status, stdout: bufferOver(result.stdout), stderr: bufferOver(result.stderr) };
  }

  // git with the settings the user's own git has, for a command that reads or writes a setting and starts no program. run() would hide core.hooksPath.
  plain(root: string, args: string[]): GitResult {
    const program = this.located();
    this.record.step(`running git ${args.join(' ')}`);
    const result = this.start({ program, root, args, env: { ...this.env, GIT_OPTIONAL_LOCKS: '0' } });
    if (result.error) throw refusalOf(args, result.error);
    if (result.status === null) throw new GitFailed(`git ${args[0]} ended by the signal ${result.signal}`);
    return { status: result.status, stdout: bufferOver(result.stdout), stderr: bufferOver(result.stderr) };
  }

  output(root: string, args: string[], extra: Env = {}, input?: Buffer): Buffer {
    const result = this.run(root, args, extra, input);
    if (result.status !== 0) throw failure(args, result);
    return result.stdout;
  }

  filterKeys(cwd: string): string[] {
    let keys = this.filters.get(cwd);
    if (keys === undefined) {
      const args = ['config', '-z', '--name-only', '--get-regexp', '^filter\\.'];
      const listed = this.start({ program: this.located(), root: cwd, args, env: { ...this.env, GIT_OPTIONAL_LOCKS: '0' } });
      if (listed.error) throw refusalOf(args, listed.error);
      const names = listed.status === 0 ? new TextDecoder().decode(listed.stdout).split('\0') : [];
      keys = names.filter((key) => /^filter\..+\.(clean|smudge|process)$/.test(key));
      this.filters.set(cwd, keys);
    }
    return keys;
  }

  private located(): string {
    this.program ??= findGit(this.env);
    if (this.program === null) throw new NoGit('git cannot be started: it is not on the PATH');
    return this.program;
  }

  // A repository's config and attributes can name programs that git starts while it only reads; these settings start none of them.
  private startsNothing(cwd: string): Env {
    const settings: [string, string][] = [
      ['core.fsmonitor', ''],
      ['core.hooksPath', devNull],
      ['diff.external', ''],
    ];
    for (const key of this.filterKeys(cwd)) settings.push([key, ''], [`${key.slice(0, key.lastIndexOf('.'))}.required`, 'false']);
    const env: Env = { ...this.env, GIT_OPTIONAL_LOCKS: '0' };
    const given = Number(env.GIT_CONFIG_COUNT);
    const start = Number.isInteger(given) && given > 0 ? given : 0;
    settings.forEach(([key, value], index) => {
      env[`GIT_CONFIG_KEY_${start + index}`] = key;
      env[`GIT_CONFIG_VALUE_${start + index}`] = value;
    });
    env.GIT_CONFIG_COUNT = String(start + settings.length);
    return env;
  }
}
