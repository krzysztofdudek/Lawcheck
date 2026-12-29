import { pathToFileURL } from 'node:url';
import { readToRunner } from '../protocol/runner-messages.js';
import type { AnswerLimits, CallFile, Entry, FromRunner, ProjectList, ToRunner } from '../protocol/runner-messages.js';
import { forgetAsks, projectFiles, readersOf, settleAsk } from './asks.js';
import type { Call, ProjectCall } from './asks.js';
import { errorText } from './error-text.js';
import { hookImports, missingOf } from './imports.js';
import { closeNetwork } from './network.js';
import { countAsyncWaits, countOwn, countRequests, keepTimersReferenced, leftBehind } from './pending.js';
import { countReadsOfLoaders, countReadsOfProcess, endLoad, readsOf, startLoad } from './reads.js';
import { oversized, withoutExtras } from './returned.js';
import { clean, record, watchBuiltins } from './trace.js';
import { loadYaml, readYaml } from './yaml.js';
import type { YamlRead } from './yaml-read.js';

type RuleFile = CallFile & ReturnType<typeof readersOf> & { is(typeId: string): boolean };

type Repo = { filesOf(typeId: string): string[] };

type Given = { repo: Repo; readYaml: (text: unknown) => YamlRead };

type Check = (input: Given & { files: RuleFile[] | ReturnType<typeof projectFiles> }) => unknown;

type Companion = (input: Given & { file: RuleFile }) => unknown;

function isCheck(value: unknown): value is Check {
  return typeof value === 'function';
}

function isCompanion(value: unknown): value is Companion {
  return typeof value === 'function';
}

// Started without a channel, the runner only shows that Node can start it: the tool does this to learn why a runner did not start.
if (process.send === undefined) process.exit(0);
const channel = process.send.bind(process);
process.send = undefined;

// macOS adds __CF_USER_TEXT_ENCODING to every process it starts, even one started with an empty environment.
for (const name of Object.keys(process.env)) delete process.env[name];

// Node makes a pipe of standard output and standard error blocking on Windows only; elsewhere a print that does not fit in the pipe waits in the runner, so a rule that prints faster than the tool relays piles up gigabytes there, out of the memory guard's sight.
for (const stream of [process.stdout, process.stderr]) Reflect.get(stream, '_handle')?.setBlocking?.(true);

if (process.argv[2] !== undefined) loadYaml(process.argv[2]);
closeNetwork();
keepTimersReferenced();
countAsyncWaits();
countReadsOfLoaders();
watchBuiltins();
countReadsOfProcess();
hookImports();

let check: Check | null = null;
let companion: Companion | null = null;
let filesOf = new Map<string, string[]>();
let listed: ProjectList | null = null;
// A rule asks is() of every file it gets, so each type's paths become a set at the first ask.
const pathSets = new WeakMap<string[], Set<string>>();
let repo: Repo | null = null;
let limits: AnswerLimits | null = null;
let loaded = false;
let reported = false;

// A rejection nobody handles, or a throw from a timer, would end the runner at a moment that depends on how many files it judges; it is reported the moment it comes, as a failure of the rule and of no file, so the result is the same alone or with other files.
function failed(error: unknown): void {
  if (reported) return;
  const message = errorText(error);
  reported = true;
  send({ kind: 'background', message, load: !loaded });
}
process.on('unhandledRejection', failed);
process.on('uncaughtException', failed);

countRequests();

function pathsOf(typeId: string): string[] {
  const list = filesOf.get(typeId);
  if (list === undefined) throw new Error(`unknown type '${typeId}'`);
  return list;
}

function hasType(path: string, typeId: string): boolean {
  const list = pathsOf(typeId);
  let paths = pathSets.get(list);
  if (paths === undefined) pathSets.set(list, (paths = new Set(list)));
  return paths.has(path);
}

// A function of its own for each call, so what a rule sets on it stays with that call.
function readerOfCall(): Given['readYaml'] {
  return (text) => readYaml(text);
}

function turn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

// How long the runner waits once, after the last call, for the timers and other work the rule left behind, as docs/script-rules.md says.
const SETTLE_MS = 2_000;

async function finish(): Promise<void> {
  const until = Date.now() + SETTLE_MS;
  await turn();
  while (!reported && Date.now() < until && leftBehind()) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!reported) send({ kind: 'finished', reads: readsOf(), clean: !leftBehind() && clean() });
}

function send(message: FromRunner): void {
  try {
    channel(message);
  } catch (error) {
    channel({ kind: 'uncloneable', message: errorText(error) } satisfies FromRunner);
  }
}

async function load({ file, rule, limits: given }: ToRunner & { kind: 'load' }, entry: Entry): Promise<void> {
  check = null;
  companion = null;
  loaded = false;
  reported = false;
  forgetAsks();
  record();
  startLoad(rule);
  limits = given;
  repo = {
    filesOf(typeId: string): string[] {
      return [...pathsOf(typeId)];
    },
  };
  let module: object;
  try {
    module = await import(`${pathToFileURL(file).href}?rule=${rule}`);
  } catch (error) {
    const missing = missingOf(error);
    send({ kind: 'load-failed', message: errorText(error), ...(missing === undefined ? {} : { missing }) });
    return;
  }
  await turn();
  endLoad();
  loaded = true;
  if (reported) return;
  const exported: unknown = Reflect.get(module, entry);
  if (entry === 'check' && isCheck(exported)) check = exported;
  else if (entry === 'companion' && isCompanion(exported)) companion = exported;
  else {
    send({ kind: 'load-failed', message: `the module exports no function ${entry}` });
    return;
  }
  send({ kind: 'loaded' });
}

async function call(file: CallFile): Promise<void> {
  let value: unknown;
  let over: ReturnType<typeof oversized>;
  const state: Call = { of: companion === null ? 'check' : 'companion', ended: false, asks: [] };
  const argument: RuleFile = { ...file, ...readersOf(state, send, file.text), is: (typeId: string) => hasType(file.path, typeId) };
  try {
    if (repo === null || limits === null) throw new Error('no rule is loaded');
    if (companion !== null) value = await companion({ file: argument, repo, readYaml: readerOfCall() });
    else if (check !== null) value = await check({ files: [argument], repo, readYaml: readerOfCall() });
    else throw new Error('no rule is loaded');
    over = companion === null ? oversized(value, limits) : null;
    if (companion === null && over === null) value = withoutExtras(value);
    // An answer the rule did not wait for still comes before the result, so the tool never meets an ask of a call it has closed.
    for (let at = 0; at < state.asks.length; at++) await state.asks[at];
  } catch (error) {
    send({ kind: 'threw', message: errorText(error) });
    return;
  } finally {
    state.ended = true;
  }
  await turn();
  if (reported) return;
  send({ ...(over ?? { kind: 'result', value }), left: leftBehind() });
}

async function callProject(): Promise<void> {
  let value: unknown;
  let over: ReturnType<typeof oversized>;
  const state: ProjectCall = { ended: false, going: new Map() };
  try {
    if (check === null || repo === null || limits === null || listed === null) throw new Error('no rule is loaded');
    value = await check({ files: projectFiles({ list: listed, call: state, send, is: hasType }), repo, readYaml: readerOfCall() });
    over = oversized(value, limits);
    if (over === null) value = withoutExtras(value);
    // An answer the rule did not wait for still comes before the result, as in the call for one file.
    while (state.going.size > 0) await Promise.all(state.going.values());
  } catch (error) {
    send({ kind: 'threw', message: errorText(error) });
    return;
  } finally {
    state.ended = true;
  }
  await turn();
  if (reported) return;
  send({ ...(over ?? { kind: 'result', value }), left: leftBehind() });
}

process.on('message', (data: unknown) => {
  countOwn();
  const message = readToRunner(data);
  if (message?.kind === 'types') filesOf = message.filesOf;
  else if (message?.kind === 'listed') listed = message.list;
  else if (message?.kind === 'project') void callProject();
  else if (message?.kind === 'load') void load(message, message.entry === 'companion' ? 'companion' : 'check');
  else if (message?.kind === 'finish') void finish();
  else if (message?.kind === 'answer') settleAsk(message.id, message.value);
  else if (message?.kind === 'call') void call(message.file);
});

send({ kind: 'ready' });
