import { existsSync } from 'node:fs';
import { connect, Server } from 'node:net';
import type { Lifetime } from '../../dist/adapters/processes/lifetime.js';
import type { Expect, Start } from './scope.ts';
import { checked, CLI, CouldNotRun, prepared, trackerOf, underway } from './start.ts';
import type { Run, ToolOptions } from './start.ts';
import { real } from './state.ts';
import { Streams } from './streams.ts';

// The test files whose runs of the tool stay in the process of the test file: src/app/run.ts gets real doors there, and no program of the tool starts but the runner of script rules and the guard. The list may only grow.
export const INSIDE_FILES = [
  'tests/acceptance/changes.test.ts',
  'tests/acceptance/ci-docs.test.ts',
  'tests/acceptance/ci-findings.test.ts',
  'tests/acceptance/docs.test.ts',
  'tests/acceptance/doctor.test.ts',
  'tests/acceptance/explain-tree.test.ts',
  'tests/acceptance/explain.test.ts',
  'tests/acceptance/first-law-docs.test.ts',
  'tests/acceptance/hostile.test.ts',
  'tests/acceptance/http-answers.test.ts',
  'tests/acceptance/http-keys.test.ts',
  'tests/acceptance/http-providers.test.ts',
  'tests/acceptance/init.test.ts',
  'tests/acceptance/languages-rules.test.ts',
  'tests/acceptance/languages.test.ts',
  'tests/acceptance/law-change.test.ts',
  'tests/acceptance/law-from-imports.test.ts',
  'tests/acceptance/law-from.test.ts',
  'tests/acceptance/law.test.ts',
  'tests/acceptance/new-languages.test.ts',
  'tests/acceptance/paths.test.ts',
  'tests/acceptance/prime.test.ts',
  'tests/acceptance/program-providers.test.ts',
  'tests/acceptance/providers.test.ts',
  'tests/acceptance/reviewer-companion.test.ts',
  'tests/acceptance/reviewer-config.test.ts',
  'tests/acceptance/reviewer-law.test.ts',
  'tests/acceptance/reviewer-order.test.ts',
  'tests/acceptance/reviewer-signers.test.ts',
  'tests/acceptance/reviewer-verdicts.test.ts',
  'tests/acceptance/reviewer.test.ts',
  'tests/acceptance/runes-limits.test.ts',
  'tests/acceptance/sarif.test.ts',
  'tests/acceptance/self-law-outside.test.ts',
  'tests/acceptance/self-law-process.test.ts',
  'tests/acceptance/self-law-rules.test.ts',
  'tests/acceptance/self-law.test.ts',
  'tests/acceptance/targets.test.ts',
  'tests/acceptance/try-faults.test.ts',
  'tests/acceptance/try-reviewer.test.ts',
  'tests/acceptance/try.test.ts',
  'tests/acceptance/uses-grammars.test.ts',
  'tests/acceptance/uses.test.ts',
  'tests/acceptance/waiver-key.test.ts',
  'tests/acceptance/waivers.test.ts',
  'tests/contract/codes.test.ts',
  'tests/contract/docs-examples.test.ts',
  'tests/environments/ci-shapes.test.ts',
  'tests/environments/shapes.test.ts',
  'tests/properties/answer.test.ts',
  'tests/properties/arguments.test.ts',
  'tests/properties/contents.test.ts',
  'tests/properties/git-states.test.ts',
  'tests/properties/glob.test.ts',
  'tests/properties/law.test.ts',
  'tests/properties/names.test.ts',
  'tests/properties/old-findings.test.ts',
  'tests/properties/rules.test.ts',
  'tests/security/key-everywhere.test.ts',
  'tests/security/key-forms.test.ts',
  'tests/security/linked.test.ts',
  'tests/security/links.test.ts',
  'tests/security/output-sources.test.ts',
  'tests/security/secrets.test.ts',
];

// Inside, the rules of a run are loaded in the test's process (tests/simulator/rules.ts), which holds nothing of a rule's isolation. A file that proves something of the runner keeps the real one, and so does each file of tests/security/.
export const REAL_RULES_FILES = [
  'tests/acceptance/hostile.test.ts',
  'tests/acceptance/reviewer-companion.test.ts',
  'tests/contract/codes.test.ts',
  'tests/environments/shapes.test.ts',
  'tests/properties/rules.test.ts',
];

export const simulatesRules = (file: string): boolean => !file.startsWith('tests/security/') && !REAL_RULES_FILES.includes(file);

// Set to 1 by --started of tests/run.ts and of tests/sabotage/run.ts: every run of the tool is then the built program again, in each file of the list.
export const STARTED_VARIABLE = 'LAWCHECK_TOOL_STARTED';

// Arguments for Node, another copy of the tool, limits of the test, standard input and Node's own variables mean something only to a program of its own.
export function runsInside(file: string, { node = [], cli, limits, stdin, env = {} }: ToolOptions): boolean {
  if (process.env[STARTED_VARIABLE] === '1' || !INSIDE_FILES.includes(file)) return false;
  return node.length === 0 && cli === undefined && limits === undefined && stdin === undefined && !Object.keys(env).some((name) => name.startsWith('NODE_'));
}

function lifetimeOf(Made: typeof Lifetime): Lifetime {
  const lifetime = new Made(process.env);
  process.on('exit', () => lifetime.endAll());
  return lifetime;
}

// Loaded by the first run, so a test file that runs nothing inside does not pay for it, and a missing build fails only the tests that need one.
async function load() {
  const [{ simulatedRules }, { heldClock }] = await Promise.all([import('../simulator/rules.ts'), import('../simulator/machine.ts')]);
  const [{ StepRecord }, { openDoors }, { version }, { absolutePath, findProgram }, { Lifetime }, { NO_CURRENT_FOLDER }, { Keys }, { run }, { safeJson, safeText }, { runtimeNow }, { internalError }, { renderErrors }, { commandNamed }] = await Promise.all([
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
    import('../../dist/core/report/errors.js'),
    import('../../dist/output/errors.js'),
    import('../../dist/steps/opening/args.js'),
  ]);
  fence();
  return { simulatedRules, heldClock, StepRecord, openDoors, version, absolutePath, findProgram, Lifetime, lifetime: lifetimeOf(Lifetime), NO_CURRENT_FOLDER, Keys, run, safeJson, safeText, runtimeNow, internalError, renderErrors, commandNamed };
}

// The runs of a test file share one lifetime, and so one guard, until one of them is given up.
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

// An error thrown in a callback ends the command of a program, and so does a promise nobody waits for, which Node turns into such an error when nothing listens for the promise. The test runner listens for both, so its listeners stand aside while a run goes on.
const CRASHES = ['uncaughtException', 'unhandledRejection'] as const;

type Ending<T> = { done: T } | { crash: unknown } | null;

// An error the run throws in the turn of its result ends a program too, so the result stands only once that turn is over.
async function settled<T>(done: T): Promise<{ done: T }> {
  await new Promise((next) => setImmediate(next));
  return { done };
}

// Nothing can end code of this process that never yields; the time limit of the test file does that. A run past its budget is given up here, with null.
async function ending<T>(work: () => Promise<T>, budget: number): Promise<Ending<T>> {
  const crashed = Promise.withResolvers<{ crash: unknown }>();
  const crash = (error: unknown) => crashed.resolve({ crash: error });
  const theirs = CRASHES.map((event) => ({ event, listeners: process.rawListeners(event) as ((...args: unknown[]) => void)[] }));
  for (const { event } of theirs) process.removeAllListeners(event);
  process.on('uncaughtException', crash);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(done, budget, null);
  });
  try {
    return await Promise.race([work().then(settled), crashed.promise, late]);
  } finally {
    clearTimeout(timer);
    for (const { event, listeners } of theirs) {
      process.removeAllListeners(event);
      for (const listener of listeners) process.on(event, listener);
    }
  }
}

const HERE = ['127.0.0.1', 'localhost', '[::1]'];

// The ports of the servers this process listens on: the fake providers of the test.
function ownPorts(): number[] {
  const handles = (process as unknown as { _getActiveHandles(): unknown[] })._getActiveHandles();
  return handles.flatMap((handle) => {
    const address = handle instanceof Server ? handle.address() : null;
    return address !== null && typeof address === 'object' ? [address.port] : [];
  });
}

const portOf = (url: URL): number => Number(url.port || (url.protocol === 'https:' ? 443 : 80));

function listens(url: URL): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ port: portOf(url), host: url.hostname.replace(/^\[|\]$/g, '') });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}

// Node then hands every request of the process to the proxy, also one to this computer.
function throughProxy(): boolean {
  const { NODE_USE_ENV_PROXY, NODE_OPTIONS = '', http_proxy, HTTP_PROXY, https_proxy, HTTPS_PROXY } = process.env;
  const asked = NODE_USE_ENV_PROXY === '1' || [...process.execArgv, ...NODE_OPTIONS.split(' ')].includes('--use-env-proxy');
  return asked && [http_proxy, HTTP_PROXY, https_proxy, HTTPS_PROXY].some((proxy) => proxy !== undefined && proxy !== '');
}

// What the run that goes on asked for past the servers of the test.
let outside = new Set<string>();

// A run inside reaches the test's own fake providers and nothing else, so no key of a test leaves the process and no model is called. A port of this computer where something else listens answers as one where nothing does, and one where nothing listens is left to fetch, which also refuses some ports by itself. A name under .invalid never resolves, so it needs no refusal. Any other address fails the run.
// The fence stays up after a run, because a run given up can still ask.
function fence(): void {
  const open = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const here = HERE.includes(url.hostname);
    if (throughProxy()) outside.add(`the proxy that NODE_USE_ENV_PROXY turns on, for ${url.origin}`);
    else if (url.hostname.endsWith('.invalid') || (here && (ownPorts().includes(portOf(url)) || !(await listens(url))))) return open(input, init);
    else if (!here) outside.add(url.origin);
    throw new TypeError('fetch failed', { cause: Object.assign(new Error(`connect ECONNREFUSED ${url.host}`), { code: 'ECONNREFUSED' }) });
  };
}

// The lifetime lists what the run started or made and has not let go of, on every system.
function heldBy(lifetime: Lifetime): string[] {
  const { runners, groups, folders } = lifetime as unknown as { runners: Set<{ pid: number }>; groups: { pid: number }[]; folders: Set<string> };
  return [...[...runners].map(({ pid }) => `the runner ${pid}`), ...groups.map(({ pid }) => `the program ${pid}`), ...folders];
}

type Keys = InstanceType<Tool['Keys']>;

function answer(loaded: Tool, { args, cwd }: Start, { env, keys, simulated, clock }: { env: NodeJS.ProcessEnv; keys: Keys; simulated: boolean; clock: boolean }, streams: Streams) {
  const { StepRecord, openDoors, lifetime, version, findProgram, run, safeText, runtimeNow } = loaded;
  const toStderr = (text: string) => streams.take('stderr', Buffer.from(`${safeText(text)}\n`));
  const { doors } = openDoors({ env, record: new StepRecord(), lifetime, print: (lines) => toStderr(keys.hide(lines)) });
  if (simulated) doors.rules = loaded.simulatedRules(doors.rules);
  if (clock) doors.machine = loaded.heldClock(doors.machine);
  return run(args, { cwd: real(cwd), doors, keys, runtime: runtimeNow(), version, programAt: (name) => findProgram(name, env), warn: toStderr });
}

// What src/cli.ts writes for a command that ends by an error nothing caught. Its thread knows the keys of the environment alone, not those the command took from its provider.
function crashed({ Keys, internalError, renderErrors, commandNamed, safeJson, safeText }: Tool, args: string[], env: NodeJS.ProcessEnv, error: unknown) {
  const keys = new Keys(env);
  const json = args.includes('--json');
  const text = renderErrors([internalError(error)], { json, hide: keys.hide, command: commandNamed(args) });
  return { stdout: json ? safeJson(keys.hiddenJson(text)) : safeText(text), code: 2 };
}

// Ends what a run holds. What still goes on of a run given up keeps the lifetime it began with, so the next run holds nothing of it.
function giveUp(loaded: Tool): void {
  loaded.lifetime.endAll();
  loaded.lifetime = lifetimeOf(loaded.Lifetime);
}

// The error may be the test's own, such as one its fake reviewer throws, and its stack says whose it is.
function withStack(broken: Error, crash: unknown): Error {
  broken.message += `\nnothing caught: ${crash instanceof Error ? crash.stack : String(crash)}`;
  return broken;
}

async function ranInside(start: Start, options: InsideOptions): Promise<Run> {
  const expect: Expect = options;
  const clock = options.realClock !== true;
  const simulated = options.simulated === true;
  const loaded = await (tool ??= load());
  const made = prepared(start, expect);
  const env = programEnv(loaded, made.env);
  const tracker = trackerOf(made, null);
  const streams = new Streams();
  const keys = new loaded.Keys(env);
  const began = Date.now();
  const asked = (outside = new Set());
  const ended = await withProcessEnv(env, () => withWarnings(streams, () => ending(() => answer(loaded, start, { env, keys, simulated, clock }, streams), made.budget)));
  const overran = ended === null || Date.now() - began > made.budget;
  const crash = ended !== null && 'crash' in ended ? ended : null;
  // A program that ends by an error takes its runners with it.
  if (crash !== null) giveUp(loaded);
  const result = ended === null ? null : 'crash' in ended ? crashed(loaded, start.args, env, ended.crash) : ended.done;
  if (result !== null) streams.take('stdout', Buffer.from(result.stdout));
  const holds = heldBy(loaded.lifetime);
  if (overran || holds.length > 0) giveUp(loaded);
  const run = checked({ ...made, tracker, streams, state: { sent: null, overran, closed: true }, began, holds }, result?.code ?? null, null);
  if (asked.size > 0) {
    // The run is closed first, so the runs after it in the same folder are compared again.
    await run.catch(() => undefined);
    throw new Error(`harness: a run inside asked for ${[...asked].join(', ')}, which is no server of the test`);
  }
  return crash === null ? run : run.catch((broken: Error) => Promise.reject(withStack(broken, crash.crash)));
}

// The clock of a run inside is held (tests/simulator/machine.ts), so a wait of the tool, such as the one before a request goes out again, takes no time; realClock leaves it real. The rules keep the runner unless simulated asks for the other side.
export type InsideOptions = ToolOptions & { simulated?: boolean };

// One run of the tool as startTool gives it, with the same checks after it, in the process of the test.
export function runInside(cwd: string, args: string[], base: NodeJS.ProcessEnv, options: InsideOptions = {}): Promise<Run> {
  if (!existsSync(CLI)) throw new CouldNotRun(`${CLI} is missing; run npm run build`);
  const own = options.env ?? {};
  const ended = inTurn(() => ranInside({ kind: 'cli', argv: [CLI, ...args], cwd, env: { ...base, ...own }, own, args }, options));
  underway(ended);
  return ended;
}
