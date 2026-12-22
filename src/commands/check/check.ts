import { judge } from '../../core/judgement/judge.js';
import type { BuiltIn, UsesRead } from '../../core/judgement/judge.js';
import { nextOf } from '../../core/judgement/next.js';
import type { TypedFile } from '../../core/law/typing.js';
import { errorItem, Stop, usage } from '../../core/report/errors.js';
import { andThen } from '../../core/report/next-steps.js';
import type { Report } from '../../core/report/shapes.js';
import { cleanMessage } from '../../core/review/answer.js';
import type { AnswerFinding } from '../../core/review/answer.js';
import { FindingBudget } from '../../core/rule-answers/budget.js';
import type { RawFinding } from '../../core/rule-answers/shapes.js';
import { comparePaths } from '../../core/text/order.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import { textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { theChange } from '../../steps/opening/change.js';
import type { Change } from '../../steps/opening/change.js';
import { atBase } from '../../steps/opening/law-changes.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { pairedWith, resolveCompanions } from '../../steps/running/portion/companions.js';
import type { Companions } from '../../steps/running/portion/companions.js';
import { providerOf } from '../../steps/running/provider.js';
import { askReviewer } from '../../steps/running/review-ask.js';
import type { ReviewsMade } from '../../steps/running/review-ask.js';
import { passesWith, verdictRoom } from '../../steps/running/review-passes.js';
import type { Passes } from '../../core/doors/verdicts.js';
import { reviewOf } from '../../steps/running/portion/review-state.js';
import type { Ask, PortionReviews, ReviewRun } from '../../steps/running/portion/review-state.js';
import { rulesOfCommit } from '../../steps/running/rules-copy.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { guardRunner, withinRulesTime } from '../../steps/running/script-guard.js';
import { boundTo, runScripts } from '../../steps/running/portion/script-rules.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import { spendAt, spendByFile } from '../../steps/running/portion/spending.js';
import { textsOf } from '../../steps/running/portion/texts.js';
import type { PortionFile } from '../../steps/running/portion/texts.js';
import { stopped } from '../../steps/running/stopped.js';
import { untypedFindings } from '../../steps/running/untyped.js';
import { readTheUses, usesFindings } from '../../steps/running/portion/uses.js';
import { readWaivers, waiversOfChange } from '../../steps/running/portion/waivers-read.js';
import type { WaiversOf } from '../../steps/running/portion/waivers-read.js';
import { printedReport } from './answer.js';
import { loadsRules, openFront, underTheGivenLaw } from './front.js';
import type { Front } from './front.js';
import { addNotes } from './notes.js';
import { againCommand, checkOptions, reviewCommand } from './options.js';
import type { CheckOptions } from './options.js';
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
  if (chosen !== null) return { base: null, from: null, changed: new Set(chosen) };
  return theChange(git, { root, files, option: base, env, setting: baseSetting, full });
}

// Every step ends the run by throwing Stop, so the first fault met is the one the run reports. The steps also spend one budget of findings, so their order decides which file an error about it names.
async function judgeFront(options: CheckOptions, context: CommandContext, front: Front): Promise<Report> {
  const { tools } = context;
  const { root, law, config, kinds: { reviewers }, typed } = front;
  const change = changeOf(options, tools, front);
  const { base, changed } = change;
  const run = options.full ? typed : typed.filter((file) => changed.has(file.path));
  run.sort((a, b) => comparePaths(a.path, b.path));
  const untyped = untypedFindings(law, options.full ? front.untyped : front.untyped.filter((path) => changed.has(path)));
  const budget = new FindingBudget();

  const reviews: ReviewRun = { root, law, config, reviewers };
  const roomOf = () => verdictRoom(tools, { ...front, reviews });
  const passesOf = () => passesWith(tools, reviews, roomOf);
  const found = await judgePortion(tools, front, { options, change, run, untyped, reviews, passesOf, budget });
  const reviewed = await review(options, context, { reviews, found, roomOf, budget });

  tools.record.step('judging the findings');
  const mode = front.chosen !== null ? 'paths' : options.full ? 'full' : 'change';
  const { uses, waiversOf, added } = found;
  const report = judge(
    { law, files: run, reviewers, changed, base, mode, strict: options.strict, unrecorded: options.law !== null },
    { raw: [...found.raw, ...reviewed.raw], builtIn: reviewed.builtIn, uses, untyped, waiversOf, added },
  );
  const missing = [...report.findings, ...report.debt].filter((f) => f.code === 'not-reviewed').length;
  report.reviews = { missing, calls_made: reviewed.sent, passes_recorded: reviewed.passesRecorded };
  const { hide } = tools;
  report.next = nextOf(report, { config, cap: capOf(options, reviews), review: reviewCommand(options, hide), hide });
  addNotes(tools, report, { options, front, change });
  return report;
}

interface ToJudge {
  options: CheckOptions;
  change: Change;
  run: TypedFile[];
  untyped: { file: string; message: string }[];
  reviews: ReviewRun;
  passesOf: () => Promise<Passes>;
  budget: FindingBudget;
}

interface PortionFound extends ReviewStates {
  uses: UsesRead;
  waiversOf: WaiversOf;
  added: Set<Waiver> | null;
  passes: Passes;
}

// The files with their texts live in this function alone, so a review that is asked later reads its file again.
async function judgePortion(tools: RunningTools, front: Front, judging: ToJudge): Promise<PortionFound> {
  const { options, change: { base, changed }, untyped, reviews, passesOf, budget } = judging;
  const run = textsOf(tools.record, front.read, judging.run);
  const { raw, companions } = await runRules(tools, front, run, budget);
  const uses = await readTheUses(tools.readers, { ...front, run, changed });
  spendByFile(budget, [...usesFindings(uses), ...untyped]);
  const waiversOf = readWaivers(front.law, run, budget);
  const passes = await passesOf();
  const portion = { ...reviews, read: front.read, companions };
  const states = reviewStates(portion, { run, waiversOf, passes, again: options.again }, budget);
  const before = base === null ? null : atBase(tools.git, front.root, base);
  const added = before === null ? null : waiversOfChange(front.law, run.filter((file) => changed.has(file.path)), waiversOf, before);
  return { ...states, raw: [...raw, ...states.raw], uses, waiversOf, added, passes };
}

interface RulesFound {
  raw: RawFinding[];
  companions: Companions;
}

async function runRules(tools: RunningTools, front: Front, run: PortionFile[], budget: FindingBudget): Promise<RulesFound> {
  const { root, kinds: { scripts, reviewers }, modules, copy } = front;
  const view = ruleView(tools.readers, front, front.typed);
  const bound = boundTo(scripts, run);
  const paired = pairedWith(reviewers, run);
  if (bound.length > 0 || paired.length > 0) guardRunner(tools, root);
  return withinRulesTime(tools.rules, async (signal) => {
    const raw = await runScripts(tools, { view, modules, copy, signal }, bound, budget);
    const companions = await resolveCompanions(tools, { view, reviewers, modules, copy, signal }, paired);
    return { raw, companions };
  });
}

function capOf({ maxCalls }: CheckOptions, { config }: ReviewRun): number {
  return maxCalls ?? config.maxCalls;
}

interface ToReview {
  reviews: ReviewRun;
  found: PortionFound;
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
  const { reviews, found: { builtIn, asks, passes }, roomOf, budget } = toReview;
  if (!options.review || asks.length === 0) {
    return { raw: [], builtIn: [...builtIn, ...missingReviews(asks, passes, budget)], sent: 0, passesRecorded: 0 };
  }
  const { env, hide } = tools;
  const provider = providerOf(tools, reviews.config, env);
  const again = reviewCommand(options, hide);
  const made = await askReviewer(tools, { reviews, asks, provider, cap: capOf(options, reviews), env, again, roomOf, warn });
  return { raw: answersOf(made, budget), builtIn, sent: made.sent, passesRecorded: made.passesRecorded };
}

interface Judged {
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

function reviewStates(reviews: PortionReviews, { run, waiversOf, passes, again }: Judged, budget: FindingBudget): ReviewStates {
  const { reviewers, config } = reviews;
  const states: ReviewStates = { raw: [], builtIn: [], asks: [] };
  for (const { path: file, text, rules } of run) {
    const reviewed = { path: file, text, waivers: present(waiversOf.get(file)).waivers };
    for (const rule of rules.filter((id) => reviewers.has(id)).sort(comparePaths)) {
      const found = reviewOf(reviews, reviewed, rule).state(passes, again);
      if (found.state === 'failed') takeFindings(states.raw, { file, rule, findings: found.findings }, budget);
      if (found.state === 'not-reviewed') states.asks.push(found.ask);
      if (found.state === 'too-large') {
        const message = `the prompt for ${rule} holds ${found.characters} characters; reviewer.max_chars is ${config.maxChars}`;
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
