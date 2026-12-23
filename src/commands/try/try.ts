import type { TypeDef } from '../../core/law/law.js';
import { ruleKind } from '../../core/law/rule-files.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { raiseStep } from '../../core/report/next-steps.js';
import { FindingBudget } from '../../core/rule-answers/budget.js';
import { comparePaths } from '../../core/text/order.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import { tryJson, tryText } from '../../output/try.js';
import type { Tried, TriedFinding, TriedRun } from '../../output/try.js';
import type { Arguments } from '../../steps/opening/args.js';
import { openLaw } from '../../steps/opening/open-law.js';
import type { Opened } from '../../steps/opening/open-law.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { Faults } from '../../steps/running/portion/faults.js';
import { reviewOf } from '../../steps/running/portion/review-state.js';
import { eachReviewed } from '../../steps/running/review-passes.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { guardRunner, withRunners } from '../../steps/running/script-guard.js';
import { runScripts } from '../../steps/running/portion/script-rules.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import type { RuleView } from '../../steps/running/portion/script-view.js';
import { inPortions } from '../../steps/running/portion/texts.js';
import type { PortionFile } from '../../steps/running/portion/texts.js';
import { stopped } from '../../steps/running/stopped.js';
import { requireFlagsOf, tryOptions } from './options.js';
import type { TryOptions } from './options.js';
import { callRuns, dryRuns } from './reviewer.js';
import type { Prompted } from './reviewer.js';
import { scriptRuns } from './script.js';
import { requireRule, targetsOf } from './targets.js';
import type { Targets } from './targets.js';
import { present } from '../../core/text/present.js';

interface Trying {
  options: TryOptions;
  opened: Opened;
  targets: Targets;
  view: RuleView;
  waiversOf: (file: PortionFile<TypeDef | null>) => Waiver[];
  severity: TriedFinding['severity'];
}

type Outcome = Pick<Tried, 'runs' | 'calls'>;

export async function tryRule(args: Arguments, context: CommandContext): Promise<Answer> {
  return stopped(async () => {
    const tried = await triedOf(tryOptions(args), context);
    const found = tried.runs.some((run) => run.findings.length > 0);
    return { code: found ? 1 : 0, stdout: context.json ? tryJson(tried) : tryText(tried, context.tools.hide) };
  });
}

async function triedOf(options: TryOptions, context: CommandContext): Promise<Tried> {
  const { id, times, dryRun } = options;
  const { cwd, tools } = context;
  const opened = openLaw(tools, { cwd, named: (law) => requireRule(law, id) });
  const { law, config, kinds } = opened;
  const kind = ruleKind(kinds, id);
  requireFlagsOf(options, kind);
  const targets = targetsOf(opened, options, kind, context);
  const { status, why } = present(law.rules.get(id));
  const ruleIds = waivable(law);
  const waiversOf = (file: PortionFile<TypeDef | null>) => waiversIn(file, ruleIds).waivers;
  const view = ruleView(tools.readers, { ...opened, cacheWrites: false }, targets.typed);
  const trying: Trying = { options, opened, targets, view, waiversOf, severity: status === 'enforced' ? 'error' : 'warning' };
  const { runs, calls } = kind === 'script' ? await byScript(tools, trying) : await byReviewer(context, trying);
  runs.sort((a, b) => comparePaths(a.file, b.file) || a.attempt - b.attempt);
  for (const run of runs) run.findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const files = targets.chosen.map((file) => file.path);
  return { rule: id, kind, status, why, files, times: times ?? 1, dryRun, runs, calls, maxChars: config.maxChars };
}

async function byScript(tools: RunningTools, { options: { id }, targets, view, waiversOf, severity }: Trying): Promise<Outcome> {
  guardRunner(tools, view.root);
  const faults = new Faults();
  const budget = new FindingBudget();
  const runs: TriedRun[] = [];
  await withRunners(tools.rules, ({ runners, time }) => {
    const run = { view, runners, modules: view.root, signal: time.signal, faults };
    return inPortions({ record: tools.record, source: view }, targets.chosen, async (files) => {
      const found = await time.during(() => runScripts(run, [{ rule: id, files }], budget));
      const tried = scriptRuns({ id, files, waiversOf: new Map(files.map((file) => [file.path, waiversOf(file)])), severity }, found);
      // One by one, since a portion can hold more small files than the arguments a call may have.
      for (const one of tried) runs.push(one);
    });
  });
  faults.end(budget);
  return { runs, calls: 0 };
}

async function promptsOf(tools: RunningTools, { options: { id }, opened, targets, view, waiversOf }: Trying): Promise<Prompted[]> {
  const { root, law, config, read, kinds } = opened;
  const reviewers = new Map([[id, present(kinds.reviewers.get(id))]]);
  const prompts: Prompted[] = [];
  await eachReviewed(tools, { view, reviewers, files: targets.chosen }, (portion, companions) => {
    const run = { root, law, config, reviewers, read, companions };
    for (const file of portion) prompts.push(reviewOf(run, { path: file.path, text: file.text, waivers: waiversOf(file) }, id).asked());
  });
  return prompts;
}

async function byReviewer(context: CommandContext, trying: Trying): Promise<Outcome> {
  const { options: { id, times, maxCalls, dryRun }, opened: { config }, severity } = trying;
  const prompts = await promptsOf(context.tools, trying);
  if (dryRun) return { runs: dryRuns(prompts, times ?? 1), calls: 0 };
  const tooLarge = prompts.filter(({ characters }) => characters > config.maxChars).map(({ ask, characters }) => {
    const message = `the prompt for ${id} holds ${characters} characters; reviewer.max_chars is ${config.maxChars}`;
    const askTheUserToRaise = raiseStep('max_chars', config.from);
    const next = `try ${id} on a smaller file, or ${askTheUserToRaise}`;
    return errorItem('too-large-to-review', message, { file: ask.file, next });
  });
  if (tooLarge.length > 0) throw new Stop(tooLarge);
  return callRuns(context, { prompts, times: times ?? 1, config, maxCalls, severity });
}
