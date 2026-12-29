import type { TypeDef } from '../../core/law/law.js';
import { ruleKind } from '../../core/law/rule-files.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { raiseStep, settingName } from '../../core/report/next-steps.js';
import { FindingBudget } from '../../core/rule-answers/budget.js';
import { comparePaths } from '../../core/text/order.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import { tryJson, tryText } from '../../output/try.js';
import type { Tried, TriedFinding, TriedRun } from '../../output/try.js';
import type { Arguments } from '../../steps/opening/args.js';
import { namesIn, nextAsGiven } from '../../steps/opening/folder-law.js';
import { namesOfRule } from '../../steps/opening/file-rule.js';
import { rulesOfCommit } from '../../steps/running/rules-copy.js';
import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import { openLaw } from '../../steps/opening/open-law.js';
import type { Opened } from '../../steps/opening/open-law.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { Faults } from '../../steps/running/portion/faults.js';
import { configOf, reviewOf } from '../../steps/running/portion/review-state.js';
import { eachReviewed } from '../../steps/running/review-passes.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { guardRunner, withRunners } from '../../steps/running/script-guard.js';
import { runScripts } from '../../steps/running/portion/script-rules.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import type { RuleView } from '../../steps/running/portion/script-view.js';
import { runProjectRules } from '../../steps/running/project-rules.js';
import { inPortions } from '../../steps/running/portion/texts.js';
import type { PortionFile } from '../../steps/running/portion/texts.js';
import { stopped } from '../../steps/running/stopped.js';
import { isAboutProject, requireFlagsOf, tryOptions } from './options.js';
import type { TryOptions } from './options.js';
import { callRuns, dryRuns } from './reviewer.js';
import type { Prompted } from './reviewer.js';
import { projectRuns, scriptRuns } from './script.js';
import { requireRule, targetsOf, wholeProject } from './targets.js';
import type { Targets } from './targets.js';
import { present } from '../../core/text/present.js';

interface Trying {
  options: TryOptions;
  opened: Opened;
  targets: Targets;
  view: RuleView;
  waiversOf: (file: PortionFile<TypeDef | null>) => Waiver[];
  severity: TriedFinding['severity'];
  // The folder the rules load from, and how their errors name its files when it is a copy.
  modules: string;
  copy?: CopyOfRules;
}

type Outcome = Pick<Tried, 'runs' | 'calls'>;

export async function tryRule(args: Arguments, context: CommandContext): Promise<Answer> {
  return stopped(async () => {
    const tried = await trialUnderTheGivenLaw(tryOptions(args), context);
    const found = tried.runs.some((run) => run.findings.length > 0);
    return { code: found ? 1 : 0, stdout: context.json ? tryJson(tried, context.tools.hide) : tryText(tried, context.tools.hide) };
  });
}

// The command that runs this trial again, which the errors of a law from a folder or of a rule from a file end with.
function trialAgain({ id, words, law, ruleFile, types, project }: TryOptions, hide: CommandContext['tools']['hide']): string {
  const rule = ruleFile === null ? id : `--rule-file ${hide(ruleFile.given)}`;
  const chosen = types === null ? (project ? ' --project' : '') : ` --types ${types.join(',')}`;
  const given = law === null ? '' : ` --law ${hide(law)}`;
  return `lawcheck try ${[rule, ...words.map(hide)].join(' ')}${chosen}${given}`;
}

async function trialUnderTheGivenLaw(options: TryOptions, context: CommandContext): Promise<Tried> {
  const { law, ruleFile } = options;
  try {
    return await triedOf(options, context);
  } catch (error) {
    if ((law === null && ruleFile === null) || !(error instanceof Stop)) throw error;
    const nameOf = ruleFile !== null ? namesOfRule(ruleFile, law) : namesIn(law ?? '');
    throw new Stop(nextAsGiven(error.errors, nameOf, trialAgain(options, context.tools.hide)), error.calls);
  }
}

async function triedOf(options: TryOptions, context: CommandContext): Promise<Tried> {
  const { id, times, dryRun } = options;
  const { cwd, tools } = context;
  const { ruleFile, types } = options;
  const opened = openLaw(tools, { cwd, lawFolder: options.law, ruleFile, named: (law) => requireRule(law, id) });
  const { law, config, kinds } = opened;
  const kind = ruleKind(kinds, id);
  requireFlagsOf(options, kind);
  const isProject = kind === 'script' && isAboutProject(law, options);
  const targets = isProject ? wholeProject(opened, context) : targetsOf(opened, options, kind, context);
  // A rule from a file may have no entry in the law, and then it has no why and each finding of it is an error.
  const entry = ruleFile === null ? present(law.rules.get(id)) : law.rules.get(id);
  const { status = 'enforced', why = null } = entry ?? {};
  const ruleIds = waivable(law).add(id);
  const waiversOf = (file: PortionFile<TypeDef | null>) => waiversIn(file, ruleIds).waivers;
  const view = ruleView(tools.readers, { ...opened, cacheWrites: false }, targets.typed);
  const severity = status === 'enforced' ? 'error' : 'warning';
  const { runs, calls } = await judged(context, { options, opened, targets, view, waiversOf, severity, modules: opened.root }, kind);
  runs.sort((a, b) => comparePaths(a.file ?? '', b.file ?? '') || a.attempt - b.attempt);
  for (const run of runs) run.findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const files = targets.chosen === null ? opened.files : targets.chosen.map((file) => file.path);
  const given = { law: options.law, ruleFile: ruleFile?.given ?? null, types, inLaw: entry !== undefined, project: isProject };
  return { rule: id, ...given, kind, status, why, files, times: times ?? 1, dryRun, runs, calls, maxChars: configOf(opened, id).maxChars };
}

async function judged(context: CommandContext, trying: Trying, kind: 'script' | 'reviewer'): Promise<Outcome> {
  const run = (ready: Trying) => (kind === 'script' ? byScript(context.tools, ready) : byReviewer(context, ready));
  const { at, root } = trying.opened;
  if (at === null) return run(trying);
  const { modules, copy, release } = rulesOfCommit(context.tools, root, at, trialAgain(trying.options, context.tools.hide));
  try {
    return await run({ ...trying, modules, copy });
  } finally {
    release();
  }
}

async function byScript(tools: RunningTools, trying: Trying): Promise<Outcome> {
  const { options: { id }, targets, view, waiversOf, severity, modules, copy } = trying;
  guardRunner(tools, view.root);
  const faults = new Faults();
  const budget = new FindingBudget();
  const runs: TriedRun[] = [];
  const { chosen, typed } = targets;
  await withRunners(tools.rules, async ({ runners, time }) => {
    const run = { view, runners, modules, copy, signal: time.signal, faults };
    if (chosen === null) {
      const asked = { run, record: tools.record, law: trying.opened.law, typed, rules: [id], budget };
      const found = await time.during(() => runProjectRules(asked));
      for (const one of projectRuns(id, found, severity)) runs.push(one);
      return;
    }
    await inPortions({ record: tools.record, source: view }, chosen, async (files) => {
      const found = await time.during(() => runScripts(run, [{ rule: id, files }], budget));
      const tried = scriptRuns({ id, files, waiversOf: new Map(files.map((file) => [file.path, waiversOf(file)])), severity }, found);
      // One by one, since a portion can hold more small files than the arguments a call may have.
      for (const one of tried) runs.push(one);
    });
  });
  faults.end(budget);
  return { runs, calls: 0 };
}

async function promptsOf(tools: RunningTools, trying: Trying): Promise<Prompted[]> {
  const { options: { id }, opened, targets, view, waiversOf, modules, copy } = trying;
  const { root, law, config, named, read, kinds } = opened;
  const reviewers = new Map([[id, present(kinds.reviewers.get(id))]]);
  const prompts: Prompted[] = [];
  await eachReviewed(tools, { view, reviewers, modules, copy, files: targets.chosen ?? [] }, (portion, companions) => {
    const run = { root, law, config, named, reviewers, read, companions };
    for (const file of portion) prompts.push(reviewOf(run, { path: file.path, text: file.text, waivers: waiversOf(file) }, id).asked());
  });
  return prompts;
}

async function byReviewer(context: CommandContext, trying: Trying): Promise<Outcome> {
  const { options: { id, times, maxCalls, dryRun }, opened, severity } = trying;
  const config = configOf(opened, id);
  const prompts = await promptsOf(context.tools, trying);
  if (dryRun) return { runs: dryRuns(prompts, times ?? 1), calls: 0 };
  const tooLarge = prompts.filter(({ characters }) => characters > config.maxChars).map(({ ask, characters }) => {
    const message = `the prompt for ${id} holds ${characters} characters; ${settingName('max_chars', config.from)} is ${config.maxChars}`;
    const askTheUserToRaise = raiseStep('max_chars', config.from);
    const next = `try ${id} on a smaller file, or ${askTheUserToRaise}`;
    return errorItem('too-large-to-review', message, { file: ask.file, next });
  });
  if (tooLarge.length > 0) throw new Stop(tooLarge);
  return callRuns(context, { prompts, times: times ?? 1, config, maxCalls, severity });
}
