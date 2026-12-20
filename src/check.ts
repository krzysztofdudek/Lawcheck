import type { CheckContext } from './args.js';
import { copyOfRules } from './adapters/rule-host/copy-of-rules.js';
import type { Passes } from './adapters/verdicts/passes.js';
import { judge } from './core/judgement/judge.js';
import type { BuiltIn } from './core/judgement/judge.js';
import { nextOf } from './core/judgement/next.js';
import { lawChangeLine } from './core/law/difference.js';
import type { TypedFile } from './core/law/typing.js';
import { Stop } from './core/report/errors.js';
import { touchesLaw } from './core/report/paths.js';
import type { ErrorItem, Report } from './core/report/shapes.js';
import { cleanMessage } from './core/review/answer.js';
import type { AnswerFinding } from './core/review/answer.js';
import { FindingBudget } from './core/rule-answers/budget.js';
import type { CopyOfRules } from './core/rule-answers/outcome-error.js';
import type { RawFinding } from './core/rule-answers/shapes.js';
import { isBinary } from './core/text/lines.js';
import { comparePaths } from './core/text/order.js';
import { hide, knownKeys } from './keys.js';
import { addedWaiversLine } from './output.js';
import { theChange } from './steps/opening/change.js';
import type { Change } from './steps/opening/change.js';
import { writeRules } from './steps/opening/commit-rules.js';
import { atBase, lawChanges } from './steps/opening/law-changes.js';
import { openLaw } from './steps/opening/open-law.js';
import type { Opened } from './steps/opening/open-law.js';
import { inOtherRepositories, unseenRepositories } from './steps/opening/other-repositories.js';
import { selectTargets } from './steps/opening/targets.js';
import { bytesOf, typeAll } from './steps/opening/work-files.js';
import type { TypedFiles } from './steps/opening/work-files.js';
import { pairedWith, resolveCompanions } from './steps/running/companions.js';
import type { Companions, CompanionRun } from './steps/running/companions.js';
import { providerOf } from './steps/running/provider.js';
import { askReviewer } from './steps/running/review-ask.js';
import type { ReviewsMade } from './steps/running/review-ask.js';
import { passesWith, verdictRoom } from './steps/running/review-passes.js';
import { reviewOf } from './steps/running/review-state.js';
import type { Ask, ReviewRun } from './steps/running/review-state.js';
import { guardRunner, withinRulesTime } from './steps/running/script-guard.js';
import { boundTo, runScripts } from './steps/running/script-rules.js';
import { ruleView } from './steps/running/script-view.js';
import { spendAt, spendByFile } from './steps/running/spending.js';
import { stopped } from './steps/running/stopped.js';
import { untypedFindings } from './steps/running/untyped.js';
import { readTheUses, usesFindings } from './steps/running/uses.js';
import { readWaivers, waiversOfChange } from './steps/running/waivers-read.js';
import type { WaiversOf } from './steps/running/waivers-read.js';
import { tools } from './thread.js';

export interface CheckOptions {
  full: boolean;
  strict?: boolean;
  base: string | null;
  lawFrom?: string | null;
  review?: boolean;
  again?: boolean;
  maxCalls?: number | null;
  paths?: string[];
}

export type CheckOutcome = { errors: ErrorItem[]; calls?: number } | { report: Report };

interface Front extends Opened, TypedFiles {
  // The files the user named, or null when the run judges the change.
  chosen: string[] | null;
  elsewhere: string[];
  // The folder the rules load from, and how their errors name its files when it is a copy.
  modules: string;
  copy?: CopyOfRules;
}

export async function check(options: CheckOptions, context: CheckContext): Promise<CheckOutcome> {
  return stopped(async () => {
    const opened = openLaw(tools, { cwd: context.cwd, lawFrom: options.lawFrom, withContext: false });
    const { root, law, at, listed, files, read, kinds } = opened;
    const words = options.paths ?? [];
    const named = { root, cwd: context.cwd, listed, words };
    const binary = (path: string) => isBinary(bytesOf(read, path));
    const chosen = words.length === 0 ? null : selectTargets({ root, cwd: context.cwd, files, binary, lenient: true }, words);
    const types = typeAll(tools.record, { root, law, files, read, unreadable: kinds.unreadable });
    const elsewhere = chosen === null ? [] : inOtherRepositories(named, chosen);
    const loads = kinds.scripts.size > 0 || [...kinds.reviewers.values()].some((reviewer) => reviewer.companion !== null);
    const front: Front = { ...opened, ...types, chosen, elsewhere, modules: root };
    if (at === null || !loads) return { report: await checkAt(options, context, front) };
    const copy = writeRules(tools.git, root, at);
    try {
      return { report: await checkAt(options, context, { ...front, modules: copy.folder, copy: copyOfRules(copy.folder, at.ref, againCommand(options)) }) };
    } finally {
      copy.release();
    }
  });
}

function lawFromPart({ lawFrom }: CheckOptions): string {
  return typeof lawFrom === 'string' ? ` --law-from ${hide(lawFrom)}` : '';
}

function basePart({ base }: CheckOptions): string {
  return base === null ? '' : ` --base ${hide(base)}`;
}

function againCommand(options: CheckOptions): string {
  return `lawcheck check${options.full ? ' --full' : ''}${options.strict === true ? ' --strict' : ''}${options.review === true ? ' --review' : ''}${basePart(options)}${lawFromPart(options)}`;
}

function reviewCommand(options: CheckOptions): string {
  return `lawcheck check${options.strict === true ? ' --strict' : ''} --review${basePart(options)}${lawFromPart(options)}`;
}

// Every step ends the run by throwing Stop, so the first fault met is the one the run reports. The steps also spend one budget of findings, so their order decides which file an error about it names.
async function checkAt(options: CheckOptions, context: CheckContext, front: Front): Promise<Report> {
  const { root, law, config, files, read, kinds, typed, chosen } = front;
  const change: Change = chosen === null ? theChange(tools.git, { root, files, option: options.base, env: context.env, full: options.full }) : { base: null, from: null, changed: new Set(chosen) };
  const { base, changed } = change;
  const run = options.full ? typed : typed.filter((file) => changed.has(file.path));
  run.sort((a, b) => comparePaths(a.path, b.path));
  const untyped = untypedFindings(law, options.full ? front.untyped : front.untyped.filter((path) => changed.has(path)));
  const budget = new FindingBudget();

  const companionRun: CompanionRun = { view: ruleView(tools.record, front, typed), reviewers: kinds.reviewers, modules: front.modules, copy: front.copy };
  const { raw, companions } = await runRules(front, companionRun, run, budget);
  const uses = await readTheUses(tools.record, { root, files, read, typed, run, changed });
  spendByFile(budget, [...usesFindings(uses), ...untyped]);
  const waiversOf = readWaivers(law, run, budget);

  const reviews: ReviewRun = { root, law, config, reviewers: kinds.reviewers, companions };
  const roomOf = () => verdictRoom(tools, reviews, companionRun, typed);
  const passes = await passesWith(reviews, roomOf);
  const states = reviewStates(reviews, { run, waiversOf, passes, again: options.again === true }, budget);
  const command = reviewCommand(options);
  const cap = options.maxCalls ?? config.maxCalls;
  const asked = options.review === true && states.asks.length > 0;
  const provider = asked ? providerOf(tools, config, context.env) : null;
  const made = asked ? await askReviewer(tools, { reviews, asks: states.asks, provider, cap, env: context.env, again: command, roomOf, warn: context.warn }) : null;
  const answered = made === null ? [] : answersOf(made, budget);
  const missing = made === null ? missingReviews(states.asks, passes, budget) : [];

  tools.record.step('judging the findings');
  const before = base === null ? null : atBase(tools.git, root, base);
  const added = before === null ? null : waiversOfChange(law, run.filter((file) => changed.has(file.path)), waiversOf, before);
  const report = judge(
    { law, files: run, reviewers: kinds.reviewers, changed, base, mode: chosen !== null ? 'paths' : options.full ? 'full' : 'change', strict: options.strict === true },
    { raw: [...raw, ...states.raw, ...answered], builtIn: [...states.builtIn, ...missing], uses, untyped, waiversOf, added },
  );
  report.reviews = {
    missing: [...report.findings, ...report.debt].filter((f) => f.code === 'not-reviewed').length,
    calls_made: made?.sent ?? 0,
    passes_recorded: made?.passesRecorded ?? 0,
  };
  report.next = nextOf(report, { config, cap, review: command, keys: knownKeys() });
  addNotes(report, options, front, change);
  return report;
}

async function runRules(front: Front, companionRun: CompanionRun, run: TypedFile[], budget: FindingBudget): Promise<{ raw: RawFinding[]; companions: Companions }> {
  const { root, kinds, modules, copy } = front;
  const scripts = boundTo(kinds.scripts, run);
  const paired = pairedWith(kinds.reviewers, run);
  if (scripts.length > 0 || paired.length > 0) guardRunner(tools.git, root);
  return withinRulesTime(async (signal) => {
    const raw = await runScripts(tools, { view: companionRun.view, modules, copy, signal }, scripts, budget);
    const companions = await resolveCompanions(tools, { ...companionRun, signal }, paired);
    return { raw, companions };
  });
}

interface Judged {
  run: TypedFile[];
  waiversOf: WaiversOf;
  passes: Passes;
  again: boolean;
}

function reviewerFindings(file: string, rule: string, findings: AnswerFinding[]): RawFinding[] {
  return findings.map(({ line, message }) => ({ rule, file, message: cleanMessage(message), ...(line === null ? {} : { line }) }));
}

function reviewStates(reviews: ReviewRun, { run, waiversOf, passes, again }: Judged, budget: FindingBudget): { raw: RawFinding[]; builtIn: BuiltIn[]; asks: Ask[] } {
  const raw: RawFinding[] = [];
  const builtIn: BuiltIn[] = [];
  const asks: Ask[] = [];
  for (const file of run) {
    const bound = file.rules.filter((rule) => reviews.reviewers.has(rule)).sort(comparePaths);
    const reviewed = { path: file.path, text: file.text, waivers: waiversOf.get(file.path)!.waivers };
    for (const rule of bound) {
      const review = reviewOf(reviews, reviewed, rule).state(passes, again);
      if (review.state === 'failed') {
        spendAt(budget, file.path, review.findings.map(({ message }) => message));
        for (const finding of reviewerFindings(file.path, rule, review.findings)) raw.push(finding);
      }
      if (review.state === 'not-reviewed') asks.push(review.ask);
      if (review.state === 'too-large') {
        const message = `the prompt for ${rule} holds ${review.characters} characters; reviewer.max_chars is ${reviews.config.maxChars}`;
        builtIn.push({ code: 'too-large-to-review', rule, file: file.path, message });
      }
    }
  }
  return { raw, builtIn, asks };
}

function answersOf({ answered, failed, sent }: ReviewsMade, budget: FindingBudget): RawFinding[] {
  if (failed.length > 0) {
    const again = 'run the same command again; what was answered is kept, so it asks only the rest';
    throw new Stop(
      failed.map((f) => ({ code: f.code, file: f.ask.file, line: null, message: f.message, ...(f.fix === undefined ? {} : { next: `${f.fix}, then ${again}` }) })),
      sent,
    );
  }
  const raw: RawFinding[] = [];
  for (const { ask, findings } of answered) {
    spendAt(budget, ask.file, findings.map(({ message }) => message), sent);
    for (const finding of reviewerFindings(ask.file, ask.rule, findings)) raw.push(finding);
  }
  return raw;
}

function missingReviews(asks: Ask[], passes: Passes, budget: FindingBudget): BuiltIn[] {
  return asks.map(({ key, rule, file }) => {
    const message = passes.uncounted(`${key} ${rule}`) ? `${rule} has a pass for this content that no signer of the law signed` : `${rule} has no verdict for this content`;
    spendAt(budget, file, [message]);
    return { code: 'not-reviewed', rule, file, message };
  });
}

function addNotes(report: Report, options: CheckOptions, front: Front, { base, changed }: Change): void {
  const { root, law, files, listed, chosen, elsewhere } = front;
  const notes: string[] = [];
  report.lawChanged = base !== null && [...changed].some(touchesLaw);
  if (report.lawChanged) {
    const told = lawChanges(tools, { root, base: base!, files, changed });
    const from = typeof options.lawFrom === 'string' ? options.lawFrom : null;
    if (!options.full && from === null) notes.push(`note: the law changed in this change; lawcheck check --full${options.base === null ? '' : ` --base ${options.base}`} shows what it finds in the rest of the code`);
    if (told.length > 0) {
      report.lawChanges = told;
      notes.push(lawChangeLine(told, from === null ? 'this change edits the law that judges it' : `this change edits its own law, and the law of ${from} judged it`));
    }
  }
  const addedLine = addedWaiversLine(report.waivers);
  if (addedLine !== null) notes.push(addedLine);
  const unseen = chosen === null ? unseenRepositories(root, listed, law) : null;
  if (unseen !== null) notes.push(unseen);
  notes.push(...elsewhere);
  report.note = notes.length === 0 ? null : notes.join('\n');
}
