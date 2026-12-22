import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { alive, inTemp, ROOT } from './helpers.ts';
import type { Run, Running } from './helpers.ts';
import { fakeWrites, startHook } from '../harness/tool.ts';
import type { HookOptions } from '../harness/tool.ts';
import { installedLawcheck, packageRunner } from '../harness/fakes.ts';

export const PLUGIN = join(ROOT, 'plugin');
export const HOOK = join(PLUGIN, 'hooks', 'lawcheck-hook.mjs');
export const NODE_DIR = dirname(process.execPath);
export const WINDOWS = process.platform === 'win32';
export const where = (program: string) =>
  WINDOWS ? execFileSync('where.exe', [program], { encoding: 'utf8' }).split(/\r?\n/)[0]!.trim() : execFileSync('sh', ['-c', `command -v ${program}`], { encoding: 'utf8' }).trim();
export const GIT_DIR = dirname(where('git'));
export const SYSTEM_ENV: NodeJS.ProcessEnv = WINDOWS ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec } : {};

export type HookRun = Run;

export interface LogLine {
  args: string[];
  cwd: string;
}

export class Bench {
  readonly bin: string;
  readonly logFile: string;
  readonly runnerLog: string;
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
    // The stand-ins of lawcheck and of the runners log their calls here. The harness fails a run that writes anything else, so a hook that keeps a file under CLAUDE_PLUGIN_DATA is caught.
    fakeWrites(dir, ['lawcheck.log', 'runner.log']);
    this.bin = join(dir, 'bin');
    this.logFile = join(dir, 'lawcheck.log');
    this.runnerLog = join(dir, 'runner.log');
    mkdirSync(this.bin, { recursive: true });
    this.script('lawcheck', installedLawcheck(this.logFile));
  }

  script(name: string, body: string[]): void {
    const path = join(this.bin, name);
    writeFileSync(path, [`#!${process.execPath}`, "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';", "import { spawn, spawnSync } from 'node:child_process';", ...body, ''].join('\n'));
    chmodSync(path, 0o755);
    // A package manager installs a program on Windows as a .cmd file of this shape.
    if (WINDOWS) writeFileSync(`${path}.cmd`, `@"${process.execPath}" "${path}" %*\r\n`);
  }

  shell(name: string, body: string[]): void {
    const path = join(this.bin, name);
    writeFileSync(path, ['#!/bin/sh', ...body, ''].join('\n'));
    chmodSync(path, 0o755);
  }

  remove(name: string): void {
    rmSync(join(this.bin, name), { force: true });
    rmSync(join(this.bin, `${name}.cmd`), { force: true });
  }

  runner(name: string, skip: number, yarn = false): void {
    this.script(name, packageRunner(this.runnerLog, { name, skip, lawcheck: join(this.bin, 'lawcheck'), yarn }));
  }

  log(): LogLine[] {
    return existsSync(this.logFile) ? readFileSync(this.logFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  }

  runners(): { runner: string; args: string[] }[] {
    return existsSync(this.runnerLog) ? readFileSync(this.runnerLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  }

  clearLog(): void {
    rmSync(this.logFile, { force: true });
    rmSync(this.runnerLog, { force: true });
  }

  env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    return { PATH: [this.bin, GIT_DIR, NODE_DIR].join(delimiter), ...SYSTEM_ENV, CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PLUGIN_DATA: join(this.dir, 'data'), ...extra };
  }
}

export function hook(bench: Bench, event: string, input: string, { env = {}, onStart, expect = {} }: { env?: NodeJS.ProcessEnv; onStart?: (running: Running) => void; expect?: HookOptions } = {}): Promise<HookRun> {
  const running = startHook(event, input, bench.env(env), expect.deadline === undefined ? { ...expect, hook: HOOK } : expect);
  onStart?.(running);
  return running.ended;
}

export class Session {
  readonly bench: Bench;
  readonly cwd: string;
  readonly id: string;
  readonly env: NodeJS.ProcessEnv;
  readonly options: HookOptions;

  constructor(bench: Bench, cwd: string, id = 's1', { env = {}, options = {} }: { env?: NodeJS.ProcessEnv; options?: HookOptions } = {}) {
    this.bench = bench;
    this.cwd = cwd;
    this.id = id;
    this.env = env;
    this.options = options;
  }

  input(source = 'startup'): string {
    return JSON.stringify({ session_id: this.id, cwd: this.cwd, hook_event_name: 'SessionStart', source });
  }

  start(source = 'startup', onStart?: (running: Running) => void): Promise<HookRun> {
    return hook(this.bench, 'session-start', this.input(source), { env: this.env, expect: this.options, ...(onStart === undefined ? {} : { onStart }) });
  }
}

const recorded = (agent: string): Record<string, unknown> => JSON.parse(readFileSync(join(ROOT, 'tests', 'agent', 'samples', `${agent}-hooks.jsonl`), 'utf8')) as Record<string, unknown>;

// The input Codex 0.171.0 gave the hook of a plugin at the start of a real session.
export const startInCodex = (bench: Bench, cwd: string, source = 'startup'): Promise<HookRun> =>
  hook(bench, 'session-start', JSON.stringify({ ...recorded('codex'), cwd, source }), { expect: { host: 'codex' } });

// The input Copilot CLI 1.0.105 gave the hook of the plugin's own manifest at the start of a real session.
export const startInCopilot = (bench: Bench, cwd: string, source = 'new'): Promise<HookRun> =>
  hook(bench, 'session-start', JSON.stringify({ ...recorded('copilot'), cwd, source }), { expect: { host: 'copilot' } });

// The input of the hook that Cursor runs for the Claude Code plugin, with the fields that Cursor's documentation of its hooks and the hooks of Cursor Agent CLI 2026.11.22 give it. No session of Cursor recorded it. Cursor runs a plugin's hook from the plugin's folder and names no cwd.
export const startInCursor = (bench: Bench, workspace: string): Promise<HookRun> =>
  hook(bench, 'session-start', JSON.stringify({ session_id: 'u1', hook_event_name: 'sessionStart', cursor_version: '2026.11.22-e9042b2', workspace_roots: [workspace], user_email: null, transcript_path: null, is_background_agent: false, composer_mode: 'agent' }), { expect: { cwd: PLUGIN } });

export async function withBench<T>(body: (bench: Bench, dir: string) => Promise<T>): Promise<T> {
  return inTemp((dir) => body(new Bench(dir), dir));
}

export function json(run: HookRun, expected: unknown, what = ''): void {
  assert.equal(run.code, 0, `${what}: ${run.stderr}`);
  assert.deepEqual(run.json, expected, what);
}

export async function ended(...pids: number[]): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    if (!pids.some(alive)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}
