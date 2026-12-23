import type { RawFinding, Reads } from '../../../core/rule-answers/shapes.js';
import type { RulesDoor, RulesTime } from '../../../core/doors/rules.js';
import { judge } from '../../../core/judgement/judge.js';
import type { FoundInRun } from '../../../core/judgement/judge.js';
import { linesAdded } from '../../../core/judgement/new-lines.js';
import { FORBIDDEN, UNTYPED } from '../../../core/judgement/settle.js';
import type { OldFound, Uncompared, Why } from '../../../core/judgement/settle.js';
import type { ReviewerRule } from '../../../core/law/rule-files.js';
import { Stop } from '../../../core/report/errors.js';
import { FindingBudget } from '../../../core/rule-answers/budget.js';
import type { CopyOfRules } from '../../../core/rule-answers/outcome-error.js';
import { decode, splitLines } from '../../../core/text/lines.js';
import { comparePaths } from '../../../core/text/order.js';
import { present } from '../../../core/text/present.js';
import { bytesOf } from '../../opening/work-files.js';
import { runOnOldTexts } from './old-rules.js';
import type { OldFile, OldRules } from './old-rules.js';
import { oldState } from './old-state.js';
import type { OldState, OldTools, StateAsked } from './old-state.js';
import { inPortions } from './texts.js';
import type { Judged, PortionFile } from './texts.js';
import { UsesOfRun } from './uses.js';
import { readWaivers } from './waivers-read.js';

export interface OldRun extends StateAsked {
  // For each file of the change, what found something in it: a script rule, a code, or null for the text alone.
  wanted: Map<string, Set<string | null>>;
  // The script rules that can read files of their own, as the texts of today showed. The old texts add those that did it there alone.
  reading: ReadonlyMap<string, Reads>;
  reviewers: Map<string, ReviewerRule>;
  modules: string;
  copy?: CopyOfRules;
  // The one clock of all script rules of the run.
  time: RulesTime;
  // The findings of files that lie under required and have no type.
  untypedAt: (paths: string[]) => FoundInRun['untyped'];
}

interface OldTask extends Judged {
  now: string;
}

type Collected = Pick<FoundInRun, 'raw' | 'waiversOf'> & Pick<FoundInRun['uses'], 'forbidden'> & Pick<OldFound, 'newLines' | 'uncompared'> & { reading: Map<string, Reads> };

// The files whose old text is judged, each at the place and with the type it had, by the rules that found something and bind it there.
function tasksOf(state: OldState, { wanted, reading }: OldRun, uncompared: Uncompared[]): OldTask[] {
  const tasks: OldTask[] = [];
  for (const [now, asked] of wanted) {
    const path = state.pathOf(now);
    if (path === null) continue;
    const why = state.texts.whyNot(path);
    if (why !== null) uncompared.push({ rule: null, file: now, why });
    const typed = why === null ? state.typed.get(path) : undefined;
    if (typed !== undefined) tasks.push({ ...typed, rules: typed.rules.filter((rule) => asked.has(rule) && !reading.has(rule)), now });
  }
  return tasks.sort((a, b) => comparePaths(a.path, b.path));
}

// A file that lost its type is no old one without: the change took it out of reach of the rules it had.
function untypedOf(state: OldState, { wanted, inWorkTree, untypedAt }: OldRun, uncompared: Uncompared[]): FoundInRun['untyped'] {
  const old: string[] = [];
  for (const [now, asked] of wanted) {
    const path = state.pathOf(now);
    if (path === null || !asked.has(UNTYPED) || !state.untyped.has(path)) continue;
    const had = inWorkTree ? state.hadType(path) : false;
    if (had === null) uncompared.push({ rule: UNTYPED, file: now, why: 'law' });
    if (had === false) old.push(path);
  }
  return untypedAt(old);
}

// A failure on an old text is no fault of the change, so it ends no run. A file that changed under the run does.
async function orUncompared<T>(work: () => Promise<T>, failed: (why: Why) => void): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof Stop) || error.errors.some(({ code }) => code === 'file-changed')) throw error;
    failed('unread');
    return null;
  }
}

interface Judging {
  run: OldRun;
  state: OldState;
  rules: OldRules;
  uses: UsesOfRun;
  budget: FindingBudget;
  collected: Collected;
}

// The lines tell apart equal findings alone, so the text of today is read again only for a file whose old text gave some.
function takeNewLines({ waiversOf, newLines }: Collected, files: OldFile[], found: Set<string>): void {
  for (const { path, lines, now } of files) {
    const held = waiversOf.get(path);
    if (!found.has(path) && !held?.waivers.length && !held?.problems.length) continue;
    newLines.set(now.path, linesAdded(splitLines(now.text()), lines));
  }
}

// A text too large for a rule or a reader ends the judgement of all the texts beside it, so each of them is then judged by itself, and only one that fails again stays uncompared.
async function judgeByRules({ run, rules, collected }: Judging, files: OldFile[]): Promise<RawFinding[]> {
  const judged = (some: OldFile[], failed: (why: Why) => void) => {
    return orUncompared(() => run.time.during(() => runOnOldTexts(rules, some)), failed);
  };
  const together = files.length > 1 ? await judged(files, () => undefined) : null;
  const answers = together === null ? [] : [together];
  for (const file of together === null ? files : []) {
    const alone = await judged([file], (why) => collected.uncompared.push({ rule: null, file: file.now.path, why }));
    if (alone !== null) answers.push(alone);
  }
  for (const { uncompared, reading } of answers) {
    collected.uncompared.push(...uncompared);
    for (const [rule, reads] of reading) collected.reading.set(rule, reads);
  }
  const raw = answers.flatMap((answer) => answer.raw);
  for (const finding of raw) collected.raw.push(finding);
  return raw;
}

async function judgeOldPortion(judging: Judging, portion: PortionFile[], nowOf: Map<string, string>): Promise<void> {
  const { run, state, uses, budget, collected } = judging;
  const files: OldFile[] = portion.map(({ path, type, rules: bound, text, lines }) => {
    const now = present(nowOf.get(path));
    return { path, type, rules: bound, text, lines, now: { path: now, text: () => decode(bytesOf(run.read, now)) } };
  });
  const failed = (rule: string | null) => (why: Why) => {
    for (const { now } of files) collected.uncompared.push({ rule, file: now.path, why });
  };
  const using = portion.filter(({ path }) => run.wanted.get(present(nowOf.get(path)))?.has(FORBIDDEN) === true);
  uses.expect(using);
  const raw = await judgeByRules(judging, files);
  const used = using.length === 0 ? null : await orUncompared(() => uses.judge(using), failed(FORBIDDEN));
  for (const one of used?.forbidden ?? []) collected.forbidden.push(structuredClone(one));
  const waivers = await orUncompared(async () => readWaivers(run.law, portion, budget), failed(null));
  // A file whose waivers were not read is not compared, and the judgement still asks for its waivers.
  for (const { path } of files) collected.waiversOf.set(path, structuredClone(waivers?.get(path) ?? { waivers: [], problems: [] }));
  takeNewLines(collected, files, new Set([...raw, ...(used?.forbidden ?? [])].map(({ file }) => file)));
  state.view.letGo();
}

// Judges the texts of the base by the rules that found something in the texts of today. It starts when every portion of the run is judged, so what fails here takes nothing from the run, and the answer does not depend on which other files the run had.
export async function judgeOldTexts(tools: OldTools & { rules: RulesDoor }, run: OldRun): Promise<OldFound> {
  const state = oldState(tools, run, run.wanted);
  const reading = new Map(run.reading);
  const collected: Collected = { raw: [], forbidden: [], waiversOf: new Map(), newLines: new Map(), reading, uncompared: [] };
  const tasks = tasksOf(state, run, collected.uncompared);
  const nowOf = new Map(tasks.map(({ path, now }) => [path, now]));
  const budget = new FindingBudget();
  const { root, modules, copy, files, read, time } = run;
  const runners = tools.rules.open();
  const rules: OldRules = {
    root, view: state.view, readers: tools.readers, today: { files, read, typed: run.typed }, runners, modules, signal: time.signal, budget,
    ...(copy === undefined ? {} : { copy }),
  };
  const uses = new UsesOfRun(tools.readers, { ...state.viewOfUses, run: tasks, changed: new Set() });
  try {
    await inPortions({ record: tools.record, source: state.view }, tasks, (portion) => {
      return judgeOldPortion({ run, state, rules, uses, budget, collected }, portion, nowOf);
    });
  } finally {
    await runners.close();
  }
  // Past its limit the budget keeps no finding, and which are missing is not known.
  if (budget.passed()) for (const now of run.wanted.keys()) collected.uncompared.push({ rule: null, file: now, why: 'many' });
  return foundIn(state, run, tasks, collected);
}

// The old texts go through the same judgement as those of today, so a waiver drops the same findings in both.
function foundIn(state: OldState, run: OldRun, tasks: OldTask[], collected: Collected): OldFound {
  const { raw, forbidden, waiversOf, newLines, reading, uncompared } = collected;
  // What such a rule says of an old text it says beside the files of today, so none of its answers is one about the base.
  for (const [file, asked] of run.wanted) {
    if (state.pathOf(file) === null) continue;
    for (const [rule, reads] of reading) if (asked.has(rule)) uncompared.push({ rule, file, why: 'reads', reads });
  }
  const untyped = untypedOf(state, run, uncompared);
  const changed = new Set([...tasks.map(({ path }) => path), ...untyped.map(({ file }) => file)]);
  const { findings } = judge(
    { law: run.law, files: tasks, reviewers: run.reviewers, changed, base: null, mode: 'change', strict: false },
    { raw, builtIn: [], uses: { forbidden, notRead: [], unresolved: [] }, untyped, waiversOf, added: null },
  );
  const nowOf = new Map([...run.wanted.keys()].map((now) => [state.pathOf(now), now]));
  return { findings: findings.map((found) => ({ ...found, file: nowOf.get(found.file) ?? found.file })), newLines, uncompared };
}
