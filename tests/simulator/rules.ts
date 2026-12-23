import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { RuleRun, RulesDoor, RuleTask } from '../../dist/core/doors/rules.js';
import { MESSAGE_CHARS, RUN_FINDINGS, RUN_MESSAGE_CHARS } from '../../dist/core/report/limits.js';
import { FindingBudget } from '../../dist/core/rule-answers/budget.js';
import type { RawFinding, RuleFile, RuleOutcome } from '../../dist/core/rule-answers/shapes.js';
import { pathsIn, validate } from '../../dist/core/rule-answers/validate.js';
import { count, points, withAmount } from '../../dist/core/text/numbers.js';
import { readersOf, settleAsk } from '../../dist/runner/asks.js';
import { errorText } from '../../dist/runner/error-text.js';
import { oversized, withoutExtras } from '../../dist/runner/returned.js';

// The rules door with the rule file loaded in the test's process. The answer is read by the code the runner and the tool read it with.
// It holds nothing of a rule's isolation: no limit of time or memory, no closed network, no limit on reading, no process of its own.
// So a rule that can reach another module, the process, the network or the console runs on the real side, as do every run whose prints are dropped and every rule about the whole project.

const LIMITS = { messageChars: MESSAGE_CHARS, findings: RUN_FINDINGS, chars: RUN_MESSAGE_CHARS };

const BEYOND = /\b(import|require|module|process|getBuiltinModule|globalThis|global|eval|Function|constructor|console|fetch|WebSocket)\b|\bfrom\s*['"`]/;

const needsRunner = (run: RuleRun): boolean => run.quiet === true || run.project !== undefined || (existsSync(run.ruleFile) && BEYOND.test(readFileSync(run.ruleFile, 'utf8')));

let loads = 0;

// Node keeps a loaded module for the life of the process, so each load has an address of its own.
async function load(run: RuleRun): Promise<Function | RuleOutcome> {
  const entry = run.entry ?? 'check';
  let module: Record<string, unknown>;
  try {
    module = await import(`${pathToFileURL(run.ruleFile).href}?rule=${run.rule}-${++loads}`);
  } catch (error) {
    return { crash: `fails to load: ${errorText(error)}` };
  }
  const exported = module[entry];
  return typeof exported === 'function' ? exported : { crash: `fails to load: the module exports no function ${entry}` };
}

function argumentFor(run: RuleRun, file: RuleFile, asks: Promise<unknown>[], failed: (error: unknown) => void) {
  const state = { of: run.entry ?? 'check', ended: false, asks };
  const send = (message: { kind: string; id?: number; what?: 'tree' | 'uses'; message?: string }) => {
    if (message.kind !== 'ask') return;
    run.serve!(message.what!, file).then((value) => settleAsk(message.id!, structuredClone(value)), failed);
  };
  const is = (typeId: string) => pathsOf(run, typeId).includes(file.path);
  return { state, argument: { path: file.path, type: file.type?.id ?? null, text: file.text, lines: [...file.lines], ...readersOf(state, send as never), is } };
}

function pathsOf(run: RuleRun, typeId: string): string[] {
  const list = run.filesOf.get(typeId);
  if (list === undefined) throw new Error(`unknown type '${typeId}'`);
  return list;
}

interface Taken {
  budget: FindingBudget;
  findings: RawFinding[];
  paths: Map<string, string[]>;
}

async function callOn(run: RuleRun, rule: Function, file: RuleFile, taken: Taken): Promise<string | null> {
  const asks: Promise<unknown>[] = [];
  const failure = Promise.withResolvers<never>();
  let broken: Error | null = null;
  const failed = (error: unknown) => failure.reject((broken = error instanceof Error ? error : new Error(String(error))));
  const { state, argument } = argumentFor(run, file, asks, failed);
  const repo = { filesOf: (typeId: string) => [...pathsOf(run, typeId)] };
  const companion = run.entry === 'companion';
  let value: unknown;
  let over: ReturnType<typeof oversized> = null;
  const answer = async () => {
    value = await rule(companion ? { file: argument, repo } : { files: [argument], repo });
    over = companion ? null : oversized(value, LIMITS);
    if (!companion && over === null) value = withoutExtras(value);
    for (let at = 0; at < asks.length; at++) await asks[at];
  };
  try {
    await Promise.race([answer(), failure.promise]);
  } catch (error) {
    // What the tool could not read ends its run, whatever the rule does with it.
    if (broken !== null) throw broken;
    return `throws on ${file.path}: ${errorText(error)}`;
  } finally {
    state.ended = true;
  }
  const big = over as ReturnType<typeof oversized>;
  if (big?.kind === 'too-long') return `returns a message of ${count(big.count)} characters for ${file.path}, and a message holds at most ${count(MESSAGE_CHARS)}`;
  if (big !== null) {
    taken.budget.take(run.rule, taken.findings, { count: big.count, chars: big.chars });
    return null;
  }
  try {
    value = structuredClone(value);
  } catch (error) {
    return `returns a value the channel cannot carry for ${file.path}: ${errorText(error)}`;
  }
  return take(run, value, file, taken);
}

function take(run: RuleRun, value: unknown, file: RuleFile, taken: Taken): string | null {
  if (run.entry === 'companion') {
    const returned = pathsIn(value);
    if ('problem' in returned) return `returns ${returned.problem} for ${file.path}`;
    taken.paths.set(file.path, returned);
    return null;
  }
  const checked = validate(run.rule, value, file);
  if ('problem' in checked) return `returns ${checked.problem} for ${file.path}`;
  taken.budget.take(run.rule, taken.findings, checked.findings);
  return null;
}

// The findings of a rule count toward the run only once the rule has ended.
async function judged(run: RuleRun): Promise<RuleOutcome> {
  const rule = await load(run);
  if (typeof rule !== 'function') return rule;
  const taken: Taken = { budget: new FindingBudget(), findings: [], paths: new Map() };
  for (const file of run.files) {
    const crash = await callOn(run, rule, file, taken);
    if (crash !== null) return { crash };
  }
  const budget = run.budget ?? new FindingBudget();
  const into: RawFinding[] = [];
  budget.take(run.rule, into, taken.findings);
  let chars = 0;
  for (const finding of taken.findings) chars += points(withAmount(finding.message, finding.amount));
  const past = { count: taken.budget.total - taken.findings.length, chars: taken.budget.chars - chars };
  if (past.count > 0 || past.chars > 0) budget.take(run.rule, into, past);
  return run.entry === 'companion' ? { findings: into, paths: taken.paths } : { findings: into };
}

// Everything that starts no runner stays the real door's.
export function simulatedRules(real: RulesDoor): RulesDoor {
  const open = (limit?: number) => {
    let runners: ReturnType<RulesDoor['open']> | null = null;
    const judge = async (tasks: RuleTask[]) => {
      const outcomes: RuleOutcome[] = [];
      for (const task of tasks) {
        if (needsRunner(task.run)) outcomes.push((await (runners ??= real.open(limit)).judge([task]))[0]!);
        else outcomes.push(task.notStarted?.() ?? (await judged(task.run)));
      }
      return outcomes;
    };
    return { judge, close: async () => runners?.close() };
  };
  return { ...real, runRule: (run) => (needsRunner(run) ? real.runRule(run) : judged(run)), open };
}
