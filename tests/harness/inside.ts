import { existsSync } from 'node:fs';
import type { Lifetime } from '../../dist/adapters/processes/lifetime.js';
import type { Expect, Start } from './scope.ts';
import { checked, CLI, CouldNotRun, prepared, trackerOf, underway } from './start.ts';
import type { Run, ToolOptions } from './start.ts';
import { real } from './state.ts';
import { Streams } from './streams.ts';

// The test files whose runs of the tool stay in the process of the test file: src/app/run.ts gets real doors there, and no program of the tool starts but the runner of script rules and the guard. The list may only grow.
export const INSIDE_FILES = [
  'tests/acceptance/explain-tree.test.ts',
  'tests/acceptance/explain.test.ts',
  'tests/acceptance/init.test.ts',
  'tests/acceptance/prime.test.ts',
  'tests/environments/ci-shapes.test.ts',
  'tests/environments/shapes.test.ts',
  'tests/properties/answer.test.ts',
  'tests/properties/arguments.test.ts',
  'tests/properties/contents.test.ts',
  'tests/properties/git-states.test.ts',
  'tests/properties/glob.test.ts',
  'tests/properties/law.test.ts',
  'tests/properties/names.test.ts',
  'tests/properties/rules.test.ts',
];

// Set to 1 by --started of tests/run.ts and of tests/sabotage/run.ts: every run of the tool is then the built program again, in each file of the list.
export const STARTED_VARIABLE = 'LAWCHECK_TOOL_STARTED';

// Arguments for Node, another copy of the tool, limits of the test, standard input and Node's own variables mean something only to a program of its own.
export function runsInside(file: string, { node = [], cli, limits, stdin, env = {} }: ToolOptions): boolean {
  if (process.env[STARTED_VARIABLE] === '1' || !INSIDE_FILES.includes(file)) return false;
  return node.length === 0 && cli === undefined && limits === undefined && stdin === undefined && !Object.keys(env).some((name) => name.startsWith('NODE_'));
}

// Loaded by the first run, so a test file that runs nothing inside does not pay for it, and a missing build fails only the tests that need one.
async function load() {
  const [{ StepRecord }, { openDoors }, { version }, { absolutePath, findProgram }, { Lifetime }, { NO_CURRENT_FOLDER }, { Keys }, { run }, { safeText }, { runtimeNow }] = await Promise.all([
    import('../../dist/adapters/machine/step-record.js'),
    import('../../dist/adapters/open-doors.js'),
    import('../../dist/adapters/own-files/package.js'),
    import('../../dist/adapters/processes/find-program.js'),
    import('../../dist/adapters/processes/lifetime.js'),
    import('../../dist/adapters/processes/start-program.js'),
    import('../../dist/app/keys.js'),
    import('../../dist/app/run.js'),
    import('../../dist/core/text/escapes.js'),
    import('../../dist/runtime.js'),
  ]);
  // One for the whole test file, so its runs share one guard.
  const lifetime = new Lifetime(process.env);
  process.on('exit', () => lifetime.endAll());
  return { StepRecord, openDoors, version, absolutePath, findProgram, lifetime, NO_CURRENT_FOLDER, Keys, run, safeText, runtimeNow };
}

type Tool = Awaited<ReturnType<typeof load>>;

let tool: Promise<Tool> | null = null;

// The environment as src/cli.ts leaves it for the command.
function programEnv({ absolutePath, NO_CURRENT_FOLDER }: Tool, given: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
  absolutePath(env);
  if (process.platform === 'win32') env[NO_CURRENT_FOLDER] = '1';
  return env;
}

// What the tool reads from the process and not from the environment it is handed: the temporary folder, and PATH for the Node a user would start.
const OF_THE_PROCESS = ['TMPDIR', 'TMP', 'TEMP', 'PATH'];

function setAll(values: NodeJS.ProcessEnv): void {
  for (const name of OF_THE_PROCESS) {
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  }
}

async function withProcessEnv<T>(env: NodeJS.ProcessEnv, work: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(OF_THE_PROCESS.map((name) => [name, process.env[name]]));
  setAll(env);
  try {
    return await work();
  } finally {
    setAll(before);
  }
}

// Node prints its warnings, such as one of a deprecated call, on the standard error of the process, which for a program is the run's own.
async function withWarnings<T>(streams: Streams, work: () => Promise<T>): Promise<T> {
  const take = ({ name, message }: Error) => streams.take('stderr', Buffer.from(`${name}: ${message}\n`));
  process.on('warning', take);
  try {
    const result = await work();
    // Node tells of a warning on the next turn.
    await new Promise((done) => setImmediate(done));
    return result;
  } finally {
    process.off('warning', take);
  }
}

// The process has one temporary folder, so one run goes on at a time. A test that holds one run and waits for another needs programs.
let last: Promise<unknown> = Promise.resolve();

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work);
  last = mine.catch(() => undefined);
  return mine;
}

// Nothing can end code of this process that never yields; the time limit of the test file does that. Any other run past its budget is given up here.
async function inTime<T>(work: Promise<T>, budget: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(done, budget, null);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// The lifetime lists what the run started or made and has not let go of, on every system.
function heldBy(lifetime: Lifetime): string[] {
  const { runners, groups, folders } = lifetime as unknown as { runners: Set<{ pid: number }>; groups: { pid: number }[]; folders: Set<string> };
  return [...[...runners].map(({ pid }) => `the runner ${pid}`), ...groups.map(({ pid }) => `the program ${pid}`), ...folders];
}

function answer(loaded: Tool, { args, cwd }: Start, env: NodeJS.ProcessEnv, streams: Streams) {
  const { StepRecord, openDoors, lifetime, version, findProgram, Keys, run, safeText, runtimeNow } = loaded;
  const keys = new Keys(env);
  const toStderr = (text: string) => streams.take('stderr', Buffer.from(`${safeText(text)}\n`));
  const { doors } = openDoors({ env, record: new StepRecord(), lifetime, print: (lines) => toStderr(keys.hide(lines)) });
  return run(args, { cwd: real(cwd), doors, keys, runtime: runtimeNow(), version, programAt: (name) => findProgram(name, env), warn: toStderr });
}

async function ranInside(start: Start, expect: Expect): Promise<Run> {
  const loaded = await (tool ??= load());
  const made = prepared(start, expect);
  const env = programEnv(loaded, made.env);
  const tracker = trackerOf(made, null);
  const streams = new Streams();
  const began = Date.now();
  const result = await withProcessEnv(env, () => withWarnings(streams, () => inTime(answer(loaded, start, env, streams), made.budget)));
  const overran = result === null || Date.now() - began > made.budget;
  if (result !== null) streams.take('stdout', Buffer.from(result.stdout));
  const holds = heldBy(loaded.lifetime);
  if (overran || holds.length > 0) loaded.lifetime.endAll();
  return checked({ ...made, tracker, streams, state: { sent: null, overran, closed: true }, began, holds }, result?.code ?? null, null);
}

// One run of the tool as startTool gives it, with the same checks after it, in the process of the test.
export function runInside(cwd: string, args: string[], base: NodeJS.ProcessEnv, options: ToolOptions = {}): Promise<Run> {
  if (!existsSync(CLI)) throw new CouldNotRun(`${CLI} is missing; run npm run build`);
  const own = options.env ?? {};
  const ended = inTurn(() => ranInside({ kind: 'cli', argv: [CLI, ...args], cwd, env: { ...base, ...own }, own, args }, options));
  underway(ended);
  return ended;
}
