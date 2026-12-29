import { judge } from '../../core/judgement/judge.js';
import type { BuiltIn, ProjectFound, UsesRead } from '../../core/judgement/judge.js';
import { nextOf } from '../../core/judgement/next.js';
import { rulesOfScope } from '../../core/law/law.js';
import type { TypedFile } from '../../core/law/typing.js';
import { errorItem, Stop, usage } from '../../core/report/errors.js';
import { andThen, settingName } from '../../core/report/next-steps.js';
import type { ErrorItem, Report } from '../../core/report/shapes.js';
import { cleanMessage } from '../../core/review/answer.js';
import type { AnswerFinding } from '../../core/review/answer.js';
import { FindingBudget } from '../../core/rule-answers/budget.js';
import type { RawFinding, Reads } from '../../core/rule-answers/shapes.js';
import { comparePaths } from '../../core/text/order.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import { textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { theChange } from '../../steps/opening/change.js';
import type { Change } from '../../steps/opening/change.js';
import { atBase } from '../../steps/opening/law-changes.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { pairedWith, resolveCompanions } from '../../steps/running/portion/companions.js';
import type { CompanionRun } from '../../steps/running/portion/companions.js';
import { Faults, STEP } from '../../steps/running/portion/faults.js';
import { askReviewer, groupsOf } from '../../steps/running/review-ask.js';
import type { ReviewsMade } from '../../steps/running/review-ask.js';
import { passesWith, verdictRoom } from '../../steps/running/review-passes.js';
import type { RulesTime } from '../../core/doors/rules.js';
import type { Passes } from '../../core/doors/verdicts.js';
import { configOf, reviewOf } from '../../steps/running/portion/review-state.js';
import type { Ask, PortionReviews, ReviewRun } from '../../steps/running/portion/review-state.js';
import { runProjectRules } from '../../steps/running/project-rules.js';
import { rulesOfCommit } from '../../steps/running/rules-copy.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { guardRunner, withRunners } from '../../steps/running/script-guard.js';
import { boundTo, runScripts } from '../../steps/running/portion/script-rules.js';
import type { RulesRun } from '../../steps/running/portion/script-rules.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import { spendAt, spendByFile } from '../../steps/running/portion/spending.js';
import { inPortions } from '../../steps/running/portion/texts.js';
import type { PortionFile } from '../../steps/running/portion/texts.js';
import { stopped } from '../../steps/running/stopped.js';
import { untypedFindings } from '../../steps/running/untyped.js';
import { usesFindings, UsesOfRun } from '../../steps/running/portion/uses.js';
import { readWaivers, waiversOfChange } from '../../steps/running/portion/waivers-read.js';
import type { WaiversOf } from '../../steps/running/portion/waivers-read.js';
import { printedReport } from './answer.js';
import { loadsRules, openFront, underTheGivenLaw } from './front.js';
import type { Front } from './front.js';
import { addNotes } from './notes.js';
import { settleOldFindings } from './old.js';
import { againCommand, checkOptions, reviewCommand } from './options.js';
import type { CheckOptions } from './options.js';
import { resultsOfLaw } from './results.js';
import { present } from '../../core/text/present.js';

export async function check(args: Arguments, context: CommandContext): Promise<Answer> {
  return stopped(async () => {
    const read = checkOptions(args);
    if ('problem' in read) throw usage(read.problem);
    const { options } = read;
    const report = await underTheGivenLaw(options, context.tools.hide, () => reportOf(options, context));
    return printedReport(report, textFlag(args, '--sarif'), context);
  });
}

async function reportOf(options: CheckOptions, context: CommandContext): Promise<Report> {
  const { tools } = context;
  const front = openFront(options, context);
  if (front.at === null || !loadsRules(front)) return judgeFront(options, context, front);
  const { modules, copy, release } = rulesOfCommit(tools, front.root, front.at, againCommand(options, tools.hide));
  try {
    return await judgeFront(options, context, { ...front, modules, copy });
  } finally {
    release();
  }
}

function changeOf({ base, full }: CheckOptions, { git, env }: RunningTools, { root, files, chosen, baseSetting }: Front): Change {
  if (chosen !== null) return { base: null, from: null, fork: null, changed: new Set(chosen) };
  return theChange(git, { root, files, option: base, env, setting: baseSetting, full });
}

// Every step ends the run by throwing Stop, so the first fault met is the one the run reports. The steps also spend one budget of findings, so their order decides which file an error about it names.
async function judgeFront(options: CheckOptions, context: CommandContext, front: Front): Promise<Report> {
  const { tools } = context;
  const { root, law, config, named, kinds: { reviewers }, typed } = front;
  const change = changeOf(options, tools, front);
  const { base, changed } = change;
  const run = options.full ? typed : typed.filter((file) => changed.has(file.path));
  run.sort((a, b) => comparePaths(a.path, b.path));
  const untyped = untypedFindings(law, options.full ? front.untyped : front.untyped.filter((path) => changed.has(path)));
  const budget = new FindingBudget();

  const reviews: ReviewRun = { root, law, config, named, reviewers };
  const roomOf = () => verdictRoom(tools, { ...front, reviews });
  const passes = once(() => passesWith(tools, reviews, roomOf));
  const { found, time, reading, crashed } = await judgeFiles(tools, front, { options, change, run, untyped, reviews, passes, budget });
  // A run that ends with exit 2 calls no reviewer.
  const asking = crashed.size === 0 ? options : { ...options, review: false };
  const reviewed = await review(asking, context, { reviews, found, passes, roomOf, budget });

  tools.record.step('judging the findings');
  const mode = front.chosen !== null ? 'paths' : options.full ? 'full' : 'change';
  const { uses, waiversOf, added, project } = found;
  const report = judge(
    {
      law, files: run, reviewers, changed, base, mode, strict: options.strict, unrecorded: options.law !== null,
      crashed: new Set(crashed.keys()),
    },
    { raw: [...found.raw, ...reviewed.raw], builtIn: reviewed.builtIn, uses, untyped, waiversOf, added, project },
  );
  const settling = { front, change, strict: options.strict, time, reading };
  const settled = await counting(reviewed.sent, () => settleOldFindings(tools, report, settling));
  const missing = [...report.findings, ...report.debt].filter((f) => f.code === 'not-reviewed').length;
  report.reviews = { missing, calls_made: reviewed.sent, passes_recorded: reviewed.passesRecorded };
  const { hide } = tools;
  // The command the next line names judges the files of the change alone, unless --strict judges every file.
  const calls = found.asks.filter(({ file }) => options.strict || changed.has(file)).length;
  const fromOf = (rule: string | null) => (rule === null ? config : configOf(reviews, rule)).from;
  report.next = nextOf(report, { config, fromOf, calls, cap: capOf(options, reviews), review: reviewCommand(options, hide), hide });
  addNotes(tools, report, { options, front, change, settled });
  if (crashed.size > 0) report.crashes = [...crashed].map(([rule, error]) => ({ rule, error }));
  if (options.tap) report.results = resultsOfLaw(front, run);
  return report;
}

// An error after the calls of the reviewer says how many were made.
async function counting<T>(calls: number, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw error instanceof Stop ? new Stop(error.errors, calls) : error;
  }
}

function once<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

interface ToJudge {
  options: CheckOptions;
  change: Change;
  run: TypedFile[];
  untyped: { file: string; message: string }[];
  reviews: ReviewRun;
  passes: () => Promise<Passes>;
  budget: FindingBudget;
}

interface Found extends ReviewStates {
  project: ProjectFound;
  uses: UsesRead;
  waiversOf: WaiversOf;
  added: Set<Waiver> | null;
}

function nothingFound({ base }: Change): Found {
  const uses = { forbidden: [], notRead: [], unresolved: [] };
  const project = { raw: [], waiversOf: new Map(), typeOf: new Map() };
  return { raw: [], builtIn: [], asks: [], project, uses, waiversOf: new Map(), added: base === null ? null : new Set() };
}

interface FilesJudged {
  found: Found;
  time: RulesTime;
  // The script rules that can read files of their own, whatever they judge.
  reading: Map<string, Reads>;
  // The script rules that crashed, whose findings are dropped.
  crashed: Map<string, ErrorItem>;
}

// Judges the files one portion after another and keeps what was found.
async function judgeFiles(tools: RunningTools, front: Front, judging: ToJudge): Promise<FilesJudged> {
  const { root, kinds: { scripts, reviewers }, typed, modules, copy } = front;
  const { change: { base, changed }, run } = judging;
  // Every check of the change runs them, one with an empty change too: an enforced one blocks until the project keeps it.
  const ofProject = front.chosen === null ? rulesOfScope(front.law, scripts, 'project') : [];
  if (ofProject.length > 0 || boundTo(scripts, run).length > 0 || pairedWith(reviewers, run).length > 0) guardRunner(tools, root);
  const view = ruleView(tools.readers, front, typed);
  const faults = new Faults();
  const ofRules = new FindingBudget();
  const found = nothingFound(judging.change);
  const reading = new Map<string, Reads>();
  const clock = await withRunners(tools.rules, async ({ runners, time }) => {
    const rules = { view, reviewers, modules, copy, runners, signal: time.signal, faults, reading };
    const uses = new UsesOfRun(tools.readers, { view, typed, run, changed, data: front.law.data });
    const atFork = once(() => (base === null ? null : atBase(tools.git, root, base)));
    const kept = { found, faults, rules, ofRules, time, uses, atFork, untyped: [...judging.untyped] };
    const asked = { run: rules, record: tools.record, law: front.law, typed, rules: ofProject, budget: ofRules };
    found.project = await time.during(() => runProjectRules(asked));
    judging.budget.addProject(ofRules);
    await inPortions({ record: tools.record, source: view }, run, (portion, isLast) => {
      return judgePortion(front, { ...judging, ...kept, isLast }, portion);
    });
    return time;
  });
  const crashed = faults.endBesideCrashes(ofRules);
  dropFindingsOf(crashed, found);
  return { found, time: clock, reading, crashed };
}

// What a rule found before it crashed depends on where the portions were cut, so none of it is printed.
function dropFindingsOf(crashed: Map<string, ErrorItem>, found: Found): void {
  if (crashed.size === 0) return;
  found.raw = found.raw.filter(({ rule }) => !crashed.has(rule));
  found.project = { ...found.project, raw: found.project.raw.filter(({ rule }) => !crashed.has(rule)) };
}

interface Judging extends Omit<ToJudge, 'run'> {
  found: Found;
  faults: Faults;
  rules: CompanionRun & RulesRun;
  // The findings of the script rules alone, which also count in the budget of the run.
  ofRules: FindingBudget;
  time: RulesTime;
  isLast: boolean;
  uses: UsesOfRun;
  atFork: () => ReturnType<typeof atBase>;
}

// The steps of one portion, in the order whose first fault the run reports.
async function judgePortion({ law, read, kinds }: Front, judging: Judging, portion: PortionFile[]): Promise<void> {
  const { options, change: { changed }, reviews, budget, found, faults, rules, ofRules, time, untyped, atFork } = judging;
  const { total, chars } = ofRules;
  judging.uses.expect(portion);
  const raw = await faults.at(STEP.rules, () => time.during(() => runScripts(rules, boundTo(kinds.scripts, portion), ofRules)));
  budget.addAt(ofRules.total - total, ofRules.chars - chars);
  const paired = pairedWith(kinds.reviewers, portion);
  const companions = await faults.at(STEP.companions, () => time.during(() => resolveCompanions(rules, paired)));
  // No rule is left to run, and an idle runner would hold its memory while the uses are read.
  if (judging.isLast) await rules.runners.close();
  const uses = await faults.at(STEP.uses, async () => {
    const judged = await judging.uses.judge(portion, judging.isLast);
    spendByFile(budget, [...usesFindings(judged), ...untyped.splice(0)]);
    return judged;
  });
  const waiversOf = await faults.at(STEP.waivers, () => readWaivers(law, portion, budget));
  if (companions === null || waiversOf === null) return;
  const states = await faults.at(STEP.reviews, async () => {
    const judged = { run: portion, waiversOf, passes: await judging.passes(), again: options.again };
    return reviewStates({ ...reviews, read, companions }, judged, budget);
  });
  const added = await faults.at(STEP.added, () => {
    const before = atFork();
    return before === null ? null : waiversOfChange(law, portion.filter((file) => changed.has(file.path)), waiversOf, before);
  });
  if (raw === null || uses === null || states === null) return;
  keep(found, { ...states, raw: [...raw, ...states.raw], uses, waiversOf, added });
}

// A string cut from a text keeps the whole text in memory, so what a portion found is copied before its texts go. One copy of both keeps a waiver the change added the same object as in the list of its file.
function keep(found: Found, { raw, builtIn, asks, uses, waiversOf, added }: Omit<Found, 'project'>): void {
  const own = structuredClone({ waiversOf, added, forbidden: uses.forbidden, unresolved: uses.unresolved });
  for (const [file, read] of own.waiversOf) found.waiversOf.set(file, read);
  for (const waiver of own.added ?? []) found.added?.add(waiver);
  if (added === null) found.added = null;
  append(found.raw, raw);
  append(found.builtIn, builtIn);
  append(found.asks, asks);
  append(found.uses.forbidden, own.forbidden);
  append(found.uses.unresolved, own.unresolved);
  append(found.uses.notRead, uses.notRead);
}

// A list of findings can be longer than the arguments a call may have.
function append<T>(to: T[], items: T[]): void {
  for (const item of items) to.push(item);
}

function capOf({ maxCalls }: CheckOptions, { config }: ReviewRun): number {
  return maxCalls ?? config.maxCalls;
}

interface ToReview {
  reviews: ReviewRun;
  found: Found;
  passes: () => Promise<Passes>;
  roomOf: () => Promise<string>;
  budget: FindingBudget;
}

interface Reviewed {
  raw: RawFinding[];
  builtIn: BuiltIn[];
  sent: number;
  passesRecorded: number;
}

async function review(options: CheckOptions, { tools, warn }: CommandContext, toReview: ToReview): Promise<Reviewed> {
  const { reviews, found: { builtIn, asks }, passes, roomOf, budget } = toReview;
  if (!options.review || asks.length === 0) {
    return { raw: [], builtIn: [...builtIn, ...missingReviews(asks, await passes(), budget)], sent: 0, passesRecorded: 0 };
  }
  const { env, hide } = tools;
  const groups = groupsOf(tools, reviews, asks, env);
  const again = reviewCommand(options, hide);
  const made = await askReviewer(tools, { reviews, asks, groups, cap: capOf(options, reviews), env, again, roomOf, warn });
  return { raw: answersOf(made, budget), builtIn, sent: made.sent, passesRecorded: made.passesRecorded };
}

interface ToState {
  run: PortionFile[];
  waiversOf: WaiversOf;
  passes: Passes;
  again: boolean;
}

interface AnswerOf {
  file: string;
  rule: string;
  findings: AnswerFinding[];
  sent?: number;
}

function takeFindings(raw: RawFinding[], { file, rule, findings, sent }: AnswerOf, budget: FindingBudget): void {
  spendAt(budget, file, findings.map(({ message }) => message), sent);
  for (const { line, message } of findings) raw.push({ rule, file, message: cleanMessage(message), ...(line === null ? {} : { line }) });
}

interface ReviewStates {
  raw: RawFinding[];
  builtIn: BuiltIn[];
  asks: Ask[];
}

function reviewStates(reviews: PortionReviews, { run, waiversOf, passes, again }: ToState, budget: FindingBudget): ReviewStates {
  const { reviewers } = reviews;
  const states: ReviewStates = { raw: [], builtIn: [], asks: [] };
  for (const { path: file, text, rules } of run) {
    const reviewed = { path: file, text, waivers: present(waiversOf.get(file)).waivers };
    for (const rule of rules.filter((id) => reviewers.has(id)).sort(comparePaths)) {
      const found = reviewOf(reviews, reviewed, rule).state(passes, again);
      if (found.state === 'failed') takeFindings(states.raw, { file, rule, findings: found.findings }, budget);
      if (found.state === 'not-reviewed') states.asks.push(found.ask);
      if (found.state === 'too-large') {
        const { maxChars, from } = configOf(reviews, rule);
        const setting = settingName('max_chars', from);
        const message = `the prompt for ${rule} holds ${found.characters} characters; ${setting} is ${maxChars}`;
        states.builtIn.push({ code: 'too-large-to-review', rule, file, message });
      }
    }
  }
  return states;
}

function answersOf({ answered, failed, sent }: ReviewsMade, budget: FindingBudget): RawFinding[] {
  if (failed.length > 0) {
    const again = 'run the same command again; what was answered is kept, so it asks only the rest';
    const nextOf = (fix: string | undefined) => (fix === undefined ? null : andThen(fix, again));
    throw new Stop(failed.map(({ code, ask, message, fix }) => errorItem(code, message, { file: ask.file, next: nextOf(fix) })), sent);
  }
  const raw: RawFinding[] = [];
  for (const { ask, findings } of answered) takeFindings(raw, { file: ask.file, rule: ask.rule, findings, sent }, budget);
  return raw;
}

function missingReviews(asks: Ask[], passes: Passes, budget: FindingBudget): BuiltIn[] {
  return asks.map(({ key, rule, file }) => {
    const isUnsigned = passes.uncounted(`${key} ${rule}`);
    const message = isUnsigned ? `${rule} has a pass for this content that no signer of the law signed` : `${rule} has no verdict for this content`;
    spendAt(budget, file, [message]);
    return { code: 'not-reviewed', rule, file, message };
  });
}
