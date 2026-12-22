import { execFileSync, spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, sep } from 'node:path';
import { budgetNamed, KILLED_GRACE_MS, LEFTOVER_GRACE_MS, RUN_BUDGET_MS, WINDOWS_KILLED_GRACE_MS } from '../numbers.ts';
import { Broken } from './invariants.ts';
import { killAll, MARK, Tracker, waitsOf } from './processes.ts';
import { caughtSignal, overrunProblem, resultProblems, type Ended, type Problem } from './result.ts';
import { close, inside, open, placed, ROOT_DIR, runFolder, type Expect, type Observer, type Scope, type Start } from './scope.ts';
import { harnessSkip } from './skips.ts';
import { real, tree } from './state.ts';
import { Streams } from './streams.ts';
import { withoutTypeStrippingWarning } from './warnings.ts';
export { withoutTypeStrippingWarning, ROOT_DIR };
export type { Expect, Observer };

export const ROOT = ROOT_DIR + sep;
export const CLI = join(ROOT_DIR, 'dist', 'cli.js');
export const HOOK = join(ROOT_DIR, 'plugin', 'hooks', 'lawcheck-hook.mjs');
// The hook with a shorter deadline that a test sets: it sets it in the plugin's own object and then imports lawcheck-hook.mjs, which runs as it ships.
export const HOOK_WITH_DEADLINE = join(ROOT_DIR, 'tests', 'harness', 'hook-with-deadline.mjs');
export const DEADLINE_VARIABLE = 'LAWCHECK_TEST_DEADLINE';
// The built tool with shorter limits that a test sets: it sets them in the tool's own table and then imports dist/bin.cjs, which runs as it ships.
export const TOOL_WITH_LIMITS = join(ROOT_DIR, 'tests', 'harness', 'tool-with-limits.mjs');
export const LIMITS_VARIABLE = 'LAWCHECK_TEST_LIMITS';
const WINDOWS = process.platform === 'win32';
// On Windows the guard ends a killed run's orphans and removes its folders only once a list of processes begun after the kill has come (R-67).
const KILLED_GRACE = WINDOWS ? WINDOWS_KILLED_GRACE_MS : KILLED_GRACE_MS;

export class CouldNotRun extends Error {
  constructor(missing: string) {
    super(`could not run: ${missing}`);
    this.name = 'CouldNotRun';
  }
}

export interface Run {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly json: any;
  readonly ms: number;
}

export interface Running {
  readonly pid: number;
  stdout(): string;
  stderr(): string;
  output(pattern: RegExp, where?: 'stdout' | 'stderr'): Promise<RegExpExecArray>;
  kill(signal?: NodeJS.Signals): void;
  readonly ended: Promise<Run>;
}

let observer: Observer | null = null;

// Open while the harness itself starts a run, so the guard of tests/harness/tool.ts lets that one start through.
export const gate = { open: 0 };

export function observe(next: Observer | null): void {
  observer = next;
}

export function compared(): void {
  observer?.compared();
}

function observed(raw: { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string; json: unknown; ms: number }): Run {
  const run = {} as Run;
  for (const key of ['code', 'signal', 'stdout', 'stderr', 'json'] as const) {
    Object.defineProperty(run, key, {
      enumerable: true,
      get() {
        observer?.compared();
        return raw[key];
      },
    });
  }
  Object.defineProperty(run, 'ms', { enumerable: true, value: raw.ms });
  return run;
}

function waitEmpty(dir: string, until: number): Promise<string[]> {
  return new Promise((done) => {
    const look = () => {
      const left = existsSync(dir) ? readdirSync(dir) : [];
      if (left.length === 0 || Date.now() >= until) done(left);
      else setTimeout(look, 20);
    };
    look();
  });
}

function killTree(pid: number): void {
  try {
    if (WINDOWS) spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      return;
    }
  }
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2)[0] !== 'Z';
  } catch {
    return true;
  }
}

function spawnRun(start: Start, env: NodeJS.ProcessEnv): ChildProcessWithoutNullStreams {
  gate.open++;
  try {
    return spawn(start.shell?.program ?? process.execPath, start.argv, { cwd: start.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: !WINDOWS, windowsVerbatimArguments: start.shell?.verbatim ?? false });
  } finally {
    gate.open--;
  }
}

// What the test did to the run, and whether the run ended.
export interface State {
  sent: NodeJS.Signals | null;
  overran: boolean;
  closed: boolean;
  waits?: string[];
}

// The timer can fire late, after the run has ended, when the harness was busy with other runs; only a run still alive then has overrun.
function budgetTimer(child: ChildProcessWithoutNullStreams, budget: number, state: State): NodeJS.Timeout {
  const pid = child.pid!;
  // Windows may give the id of an ended program to a stranger. Elsewhere the id still names the group of what the program left.
  const overrun = (ended: boolean) => {
    state.overran = true;
    if (!ended) state.waits = waitsOf(pid);
    if (!ended || !WINDOWS) killTree(pid);
    child.stdout.destroy();
    child.stderr.destroy();
  };
  return setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null && running(pid)) overrun(false);
    else setTimeout(() => !state.closed && overrun(true), KILLED_GRACE_MS).unref();
  }, budget);
}

// A run whose folders are made and whose surroundings are recorded, before anything of it runs.
interface Prepared {
  start: Start;
  expect: Expect;
  scope: Scope;
  own: { dir: string; home: string; temp: string };
  budget: number;
  mark: string;
  env: NodeJS.ProcessEnv;
}

interface Launched extends Prepared {
  tracker: Tracker;
  streams: Streams;
  state: State;
  began: number;
  // What a run inside the test's process has not let go of at its end.
  holds?: string[];
}

async function leftProcesses(tracker: Tracker, grace: number, alone: boolean): Promise<Problem[]> {
  const until = Date.now() + grace;
  let left = tracker.alive(alone);
  while (left.length > 0 && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 20));
    left = tracker.alive(alone);
  }
  if (left.length === 0) return [];
  const problem: Problem = ['harness-6', `alive ${grace} ms after the run ended: ${tracker.describe(left)}`];
  killAll(left);
  return [problem];
}

async function leftFiles(own: Launched['own'], grace: number): Promise<Problem[]> {
  const problems: Problem[] = [];
  const leftTemp = await waitEmpty(own.temp, Date.now() + grace);
  if (leftTemp.length > 0) problems.push(['harness-8', `the run left ${leftTemp.slice(0, 10).join(', ')} in its temporary directory`]);
  // Windows makes the folders of a profile (AppData\\Local\\Microsoft\\...) for a program that asks where one is, PowerShell among them; there only a file in the home counts.
  const written = [...tree(own.home).keys()].filter((path) => !WINDOWS || !path.endsWith('/'));
  if (written.length > 0) problems.push(['harness-8', `the run wrote ${written.slice(0, 10).join(', ')} in its home folder`]);
  return problems;
}

function broken(problems: Problem[], { start, code, signal, stdout, stderr }: Ended): Broken {
  const detail = problems.map(([id, text]) => `${id}: ${text}`).join('\n') + `\nthe run: ${start.args.join(' ')} in ${start.cwd}\nexit ${code}${signal ? ` by ${signal}` : ''}\nstdout: ${JSON.stringify(stdout.slice(0, 2000))}\nstderr: ${JSON.stringify(stderr.slice(0, 2000))}`;
  return new Broken(problems[0]![0], detail.slice(detail.indexOf(':') + 2));
}

export function prepared(start: Start, expect: Expect): Prepared {
  const budget = expect.budget !== undefined ? budgetNamed(expect.budget) : (observer?.budget() ?? RUN_BUDGET_MS);
  const scope = open(start, expect, observer);
  const own = runFolder(scope.folder);
  const mark = randomBytes(8).toString('hex');
  return { start, expect, scope, own, budget, mark, env: { ...placed(start.env, start.own, own.home, own.temp), [MARK]: mark } };
}

// Looks for the processes of a run by its mark and its folders, and, below the process of a started program, by their parents.
export function trackerOf({ mark, own, scope }: Prepared, pid: number | null): Tracker {
  return new Tracker(pid, mark, [own.dir, ...(scope.folder ? [scope.folder] : []), ...(scope.top ? [scope.top] : [])], !harnessSkip('no process of the run is left alive'));
}

// Every check of a run once it ended, in the order its problems are reported: processes left, the budget, what it printed and exited with, and what it left on disk.
async function finish(run: Launched, code: number | null, signal: NodeJS.Signals | null): Promise<Run | Broken> {
  const { start, expect, scope, own, tracker, streams, state } = run;
  const ms = Date.now() - run.began;
  tracker.stop();
  streams.end(start, WINDOWS);
  const grace = state.sent !== null || state.overran ? KILLED_GRACE : LEFTOVER_GRACE_MS;
  const problems = await leftProcesses(tracker, grace, scope.runs === 1);
  if (run.holds !== undefined && run.holds.length > 0) problems.push(['harness-6', `the run ended and still held ${run.holds.join(', ')}`]);
  if (state.overran) problems.push(overrunProblem(run.budget, { stdout: streams.stdout, lastMs: streams.last === null ? null : streams.last - run.began, waits: state.waits }));
  const ended: Ended = { start, expect, code, signal, stdout: streams.stdout, stderr: streams.stderr, bytes: streams.bytes, sent: state.sent, caught: caughtSignal(state.sent), overran: state.overran };
  const checked = resultProblems(ended);
  problems.push(...checked.problems, ...(await leftFiles(own, grace)));
  rmSync(own.dir, { recursive: true, force: true, maxRetries: 10 });
  problems.push(...close(scope));
  if (problems.length > 0) return broken(problems, ended);
  return observed({ code, signal, stdout: streams.stdout, stderr: streams.stderr, json: start.kind === 'hook' ? (checked.document ?? null) : checked.document, ms });
}

// The run as the test gets it. A broken invariant also fails the test that never looks at its run.
export async function checked(run: Launched, code: number | null, signal: NodeJS.Signals | null): Promise<Run> {
  const result = await finish(run, code, signal).catch((error: unknown) => new Error(`harness: finishing the run failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`));
  if (!(result instanceof Error)) return result;
  observer?.failed(result);
  throw result;
}

// Tells the test that a run of the tool is on, and holds the end of the test until the run has ended.
export function underway(ended: Promise<Run>): void {
  observer?.started();
  ended.catch(() => {});
  observer?.pending(ended);
}

function settled(run: Launched, child: ChildProcessWithoutNullStreams, timer: NodeJS.Timeout): Promise<Run> {
  return new Promise<Run>((resolve, reject) => {
    child.on('error', (error) => {
      clearTimeout(timer);
      run.tracker.stop();
      reject(error);
    });
    child.on('close', (code, signal) => {
      run.state.closed = true;
      clearTimeout(timer);
      checked(run, code, signal).then(resolve, reject);
    });
  });
}

function launched(start: Start, expect: Expect): { run: Launched; child: ChildProcessWithoutNullStreams; timer: NodeJS.Timeout } {
  const made = prepared(start, expect);
  const began = Date.now();
  const child = spawnRun(start, made.env);
  if (child.pid === undefined) {
    close(made.scope);
    throw new Error(`harness: ${start.argv.join(' ')} did not start`);
  }
  const tracker = trackerOf(made, child.pid);
  const streams = new Streams();
  const state: State = { sent: null, overran: false, closed: false };
  child.stdout.on('data', (chunk: Buffer) => streams.take('stdout', chunk));
  child.stderr.on('data', (chunk: Buffer) => streams.take('stderr', chunk));
  child.stdin.on('error', () => {});
  child.stdin.end(start.stdin ?? '');
  const timer = budgetTimer(child, made.budget, state);
  return { run: { ...made, tracker, streams, state, began }, child, timer };
}

function launch(start: Start, expect: Expect): Running {
  if (start.kind === 'cli' && start.shell === undefined) {
    const cli = start.argv[start.argv.length - start.args.length - 1]!;
    if (!existsSync(cli)) throw new CouldNotRun(`${cli} is missing; run npm run build`);
  }
  const { run, child, timer } = launched(start, expect);
  const ended = settled(run, child, timer);
  underway(ended);
  const { streams, state } = run;
  return {
    pid: child.pid!,
    stdout: () => streams.stdout,
    stderr: () => streams.stderr,
    output: (pattern: RegExp, where: 'stdout' | 'stderr' = 'stderr') => streams.wait(pattern, where),
    kill(signal: NodeJS.Signals = 'SIGTERM') {
      state.sent = signal;
      child.kill(signal);
    },
    ended,
  };
}

export interface ToolOptions extends Expect {
  env?: NodeJS.ProcessEnv;
  node?: string[];
  cli?: string;
  stdin?: string;
  // Limits of dist/adapters/rule-host/rule-run.js, each shorter than the one the tool ships, for a test of what happens at a limit.
  limits?: { ruleMs?: number };
}

export function startTool(cwd: string, args: string[], base: NodeJS.ProcessEnv, options: ToolOptions = {}): Running {
  if (options.limits !== undefined && options.cli !== undefined) throw new Error('harness: a tool started with limits of the test is the built tool');
  const cli = options.limits !== undefined ? TOOL_WITH_LIMITS : (options.cli ?? CLI);
  const own = options.env ?? {};
  const env = { ...base, ...own, ...(options.limits === undefined ? {} : { [LIMITS_VARIABLE]: JSON.stringify(options.limits) }) };
  return launch({ kind: 'cli', argv: [...(options.node ?? []), cli, ...args], cwd, env, own, stdin: options.stdin, args }, options);
}

export interface HookOptions extends Expect {
  hook?: string;
  cwd?: string;
  host?: string;
  // A deadline in seconds, shorter than the one the plugin ships, for a test of what happens at the deadline.
  deadline?: number;
}

export function startHook(event: string, input: string, env: NodeJS.ProcessEnv, options: HookOptions = {}): Running {
  if (options.deadline !== undefined && options.hook !== undefined) throw new Error('harness: a hook started with a deadline of the test is the plugin\'s own hook');
  const hook = options.deadline === undefined ? (options.hook ?? HOOK) : HOOK_WITH_DEADLINE;
  const all = options.deadline === undefined ? env : { ...env, [DEADLINE_VARIABLE]: String(options.deadline) };
  const args = options.host === undefined ? [event] : [event, '--host', options.host];
  return launch({ kind: 'hook', argv: [hook, ...args], cwd: options.cwd ?? ROOT_DIR, env: all, own: env, stdin: input, args }, options);
}

const TOOL_FILES = [CLI, HOOK, HOOK_WITH_DEADLINE, TOOL_WITH_LIMITS, join(ROOT_DIR, 'plugin', 'hooks')];

export function startProgram([script, ...args]: string[], cwd: string, base: NodeJS.ProcessEnv, options: Expect & { env?: NodeJS.ProcessEnv } = {}): Running {
  const path = real(script!);
  if (TOOL_FILES.some((file) => inside(path, file)) || /[\\/]dist[\\/]/.test(path) || path.endsWith('.tgz')) throw new Error(`harness: ${script} is Lawcheck itself; start it with startTool or startHook`);
  const own = options.env ?? {};
  return launch({ kind: 'program', argv: [path, ...args], cwd, env: { ...base, ...own }, own, args: [path, ...args] }, options);
}

export type Shell = 'sh' | 'PowerShell' | 'cmd' | 'Git Bash';

function shellOf(shell: Shell, line: string): { program: string; argv: string[]; verbatim: boolean } {
  if (shell === 'sh') return { program: 'sh', argv: ['-c', line], verbatim: false };
  if (shell === 'Git Bash') return { program: join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'), argv: ['-c', line], verbatim: false };
  if (shell === 'PowerShell') return { program: 'powershell.exe', argv: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', line], verbatim: false };
  return { program: process.env.ComSpec ?? 'cmd.exe', argv: ['/d', '/c', line], verbatim: true };
}

// The installed lawcheck started by its bare name from a shell, as a user types the line, with every check of a run of the tool.
export function startShell({ shell, line }: { shell: Shell; line: string }, cwd: string, base: NodeJS.ProcessEnv, options: Expect & { env?: NodeJS.ProcessEnv } = {}): Running {
  const words = line.split(' ');
  if (words[0] !== 'lawcheck') throw new Error(`harness: a shell line starts lawcheck by its name, and "${line}" does not`);
  const { program, argv, verbatim } = shellOf(shell, line);
  const own = options.env ?? {};
  return launch({ kind: 'cli', shell: { program, verbatim }, argv, cwd, env: { ...base, ...own }, own, args: words.slice(1) }, options);
}

// npm on Windows is a .cmd file, which execFile cannot start; under npm, npm_execpath names npm's own script, which Node starts everywhere.
function npm(args: string[], cwd: string): string {
  const program = process.env.npm_execpath ? process.execPath : WINDOWS ? 'npm.cmd' : 'npm';
  const all = process.env.npm_execpath ? [process.env.npm_execpath, ...args] : args;
  return execFileSync(program, all, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: !process.env.npm_execpath && WINDOWS });
}

// The packed tarball, unpacked into a folder of the test with the checkout's node_modules beside it: the files a user installs, started as the package's bin.
export function unpackTarball(folder: string): string {
  if (!existsSync(CLI)) throw new CouldNotRun(`${CLI} is missing; run npm run build`);
  const packed = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', folder], ROOT_DIR)) as { filename: string }[];
  const tarball = join(folder, packed[0]!.filename);
  execFileSync('tar', ['-xzf', tarball, '-C', folder], { stdio: 'ignore' });
  rmSync(tarball);
  const dir = join(folder, 'package');
  symlinkSync(join(ROOT_DIR, 'node_modules'), join(dir, 'node_modules'), WINDOWS ? 'junction' : 'dir');
  return join(dir, 'dist', 'cli.js');
}
