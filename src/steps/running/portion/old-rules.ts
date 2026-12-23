import { join } from 'node:path';
import type { ReadersDoor } from '../../../core/doors/readers.js';
import type { OpenRunners, RuleTask, Serve } from '../../../core/doors/rules.js';
import type { Uncompared, Why } from '../../../core/judgement/settle.js';
import type { Read } from '../../../core/law/typing.js';
import type { FindingBudget } from '../../../core/rule-answers/budget.js';
import { findingAsGiven } from '../../../core/rule-answers/outcome-error.js';
import type { CopyOfRules } from '../../../core/rule-answers/outcome-error.js';
import type { RawFinding, RuleFailure, RuleFile, RuleOutcome, Reads } from '../../../core/rule-answers/shapes.js';
import { present } from '../../../core/text/present.js';
import { boundTo, ruleFileOf } from './script-rules.js';
import type { BoundRule } from './script-rules.js';
import type { RuleView } from './script-view.js';
import type { PortionFile } from './texts.js';

// A text of the base, with the path and the text its file has now.
export interface OldFile extends PortionFile {
  now: { path: string; text: () => string };
}

export interface OldRules {
  root: string;
  view: RuleView;
  readers: ReadersDoor;
  today: { files: string[]; read: Read };
  // Runners of their own: a rule's module stays loaded in its runner, and one that remembers what it said of a path would give the old text the answer of today.
  runners: OpenRunners;
  modules: string;
  copy?: CopyOfRules;
  signal: AbortSignal;
  budget: FindingBudget;
}

export interface OldAnswers {
  raw: RawFinding[];
  uncompared: Uncompared[];
  reading: Map<string, Reads>;
}

type Answered = Awaited<ReturnType<Serve>>;

function treeState(answer: Answered): string {
  if (answer.absent !== null) return answer.absent;
  return 'tree' in answer && answer.tree.types.includes('ERROR') ? 'broken' : 'whole';
}

async function stateNow({ root, readers, today }: OldRules, { now }: OldFile): Promise<string> {
  const file = { path: now.path, text: now.text() };
  const { absent, nodes } = await readers.wholeTree({ root, ...today, typed: [], cacheWrites: false }, file);
  return absent ?? (nodes?.some(({ type }) => type === 'ERROR') === true ? 'broken' : 'whole');
}

// What a rule finds in a text that did not parse, or that no reader could read, may come from that alone. It is compared only when the text of today is in the same state.
function watched(run: OldRules, { rule, files }: BoundRule<OldFile>, uncompared: Uncompared[]): Serve {
  const serve: Serve = run.view.reader.serve(files, `the script rule ${rule}`);
  const byPath = new Map(files.map((file) => [file.path, file]));
  return async (what, asked) => {
    const answer = await serve(what, asked);
    const state = what === 'uses' && answer.absent === null ? treeState(await serve('tree', asked)) : treeState(answer);
    const file = present(byPath.get(asked.path));
    if (state !== 'whole' && state !== (await stateNow(run, file))) {
      uncompared.push({ rule, file: file.now.path, why: state === 'broken' ? 'broken' : 'unread' });
    }
    return answer;
  };
}

function oldTaskOf(run: OldRules, bound: BoundRule<OldFile>, uncompared: Uncompared[]): RuleTask {
  const { root, view: { filesOf }, modules, signal, budget } = run;
  const { rule, files } = bound;
  const serve = watched(run, bound, uncompared);
  // What a rule prints was printed when it judged the text of today.
  return { run: { root, rule, ruleFile: join(modules, ruleFileOf(rule)), files, filesOf, budget, signal, serve, quiet: true } };
}

function whyOf(failure: RuleFailure): Why {
  if ('slow' in failure) return 'slow';
  return 'crash' in failure && /^passes [\d.]+ seconds/.test(failure.crash) ? 'slow' : 'crashed';
}

// A rule that fails on one text says nothing of the others it had, so it judges each of them once more by itself.
export async function runOnOldTexts(run: OldRules, portion: OldFile[]): Promise<OldAnswers> {
  const answers: OldAnswers = { raw: [], uncompared: [], reading: new Map() };
  const judge = (bound: BoundRule<OldFile>[]) => run.runners.judge(bound.map((one) => oldTaskOf(run, one, answers.uncompared)));
  const take = ({ rule }: BoundRule<OldFile>, outcome: RuleOutcome): RuleFailure | null => {
    if (!('findings' in outcome)) return outcome;
    if (outcome.reads !== undefined) answers.reading.set(rule, outcome.reads);
    for (const finding of outcome.findings) answers.raw.push(findingAsGiven(finding, run.copy));
    return null;
  };
  const bound = boundTo(new Set(portion.flatMap(({ rules }) => rules)), portion);
  const first = await judge(bound);
  const failed = bound.filter((one, at) => take(one, present(first[at])) !== null);
  const alone = failed.flatMap(({ rule, files }) => files.map((file) => ({ rule, files: [file] })));
  if (alone.length === 0) return answers;
  const second = await judge(alone);
  for (const [at, one] of alone.entries()) {
    const failure = take(one, present(second[at]));
    if (failure !== null) for (const { now } of one.files) answers.uncompared.push({ rule: one.rule, file: now.path, why: whyOf(failure) });
  }
  return answers;
}
