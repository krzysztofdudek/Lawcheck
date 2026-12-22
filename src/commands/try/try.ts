import { ruleKind } from '../../core/law/rule-files.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { raiseStep } from '../../core/report/next-steps.js';
import { comparePaths } from '../../core/text/order.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import { tryJson, tryText } from '../../output/try.js';
import type { Tried, TriedFinding } from '../../output/try.js';
import type { Arguments } from '../../steps/opening/args.js';
import { namesIn, nextAsGiven } from '../../steps/opening/folder-law.js';
import { namesOfRule } from '../../steps/opening/file-rule.js';
import { rulesOfCommit } from '../../steps/running/rules-copy.js';
import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import { openLaw } from '../../steps/opening/open-law.js';
import type { Opened } from '../../steps/opening/open-law.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { resolveCompanions } from '../../steps/running/portion/companions.js';
import type { Companions } from '../../steps/running/portion/companions.js';
import { reviewOf } from '../../steps/running/portion/review-state.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { guardRunner, withinRulesTime } from '../../steps/running/script-guard.js';
import { runScript } from '../../steps/running/portion/script-rules.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import { stopped } from '../../steps/running/stopped.js';
import { requireFlagsOf, tryOptions } from './options.js';
import type { TryOptions } from './options.js';
import { callRuns, dryRuns } from './reviewer.js';
import { scriptRuns } from './script.js';
import { requireRule, targetsOf } from './targets.js';
import type { Targets } from './targets.js';
import { present } from '../../core/text/present.js';

interface Trying {
  options: TryOptions;
  opened: Opened;
  targets: Targets;
  waiversOf: Map<string, Waiver[]>;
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
function trialAgain({ id, words, law, ruleFile, types }: TryOptions, hide: CommandContext['tools']['hide']): string {
  const rule = ruleFile === null ? id : `--rule-file ${hide(ruleFile.given)}`;
  const chosen = types === null ? '' : ` --types ${types.join(',')}`;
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
  const targets = targetsOf(opened, options, kind, context);
  // A rule from a file may have no entry in the law, and then it has no why and each finding of it is an error.
  const entry = ruleFile === null ? present(law.rules.get(id)) : law.rules.get(id);
  const { status = 'enforced', why = null } = entry ?? {};
  const ruleIds = waivable(law).add(id);
  const waiversOf = new Map(targets.chosen.map((file) => [file.path, waiversIn(file, ruleIds).waivers]));
  const severity = status === 'enforced' ? 'error' : 'warning';
  const { runs, calls } = await judged(context, { options, opened, targets, waiversOf, severity, modules: opened.root }, kind);
  runs.sort((a, b) => comparePaths(a.file, b.file) || a.attempt - b.attempt);
  for (const run of runs) run.findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const files = targets.chosen.map((file) => file.path);
  const given = { law: options.law, ruleFile: ruleFile?.given ?? null, types, inLaw: entry !== undefined };
  return { rule: id, ...given, kind, status, why, files, times: times ?? 1, dryRun, runs, calls, maxChars: config.maxChars };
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
  const { options: { id }, opened, targets, waiversOf, severity, modules, copy } = trying;
  const files = targets.chosen;
  const { root } = opened;
  const view = ruleView(tools.readers, opened, targets.typed, false);
  guardRunner(tools, root);
  const found = await withinRulesTime(tools.rules, (signal) => runScript(tools, { view, modules, copy, signal }, { rule: id, files }));
  return { runs: scriptRuns({ id, files, waiversOf, severity }, found), calls: 0 };
}

async function companionsOf(tools: RunningTools, { options: { id }, opened, targets, modules, copy }: Trying): Promise<Companions> {
  const { root, kinds: { reviewers } } = opened;
  if (present(reviewers.get(id)).companion === null) return new Map();
  guardRunner(tools, root);
  const view = ruleView(tools.readers, opened, targets.typed, false);
  const bound = [{ rule: id, files: targets.chosen }];
  return withinRulesTime(tools.rules, (signal) => resolveCompanions(tools, { view, reviewers, modules, copy, signal }, bound));
}

async function byReviewer(context: CommandContext, trying: Trying): Promise<Outcome> {
  const { options: { id, times, maxCalls, dryRun }, opened, targets, waiversOf, severity } = trying;
  const { root, law, config, kinds: { reviewers } } = opened;
  const run = { root, law, config, reviewers, read: opened.read, companions: await companionsOf(context.tools, trying) };
  const prompts = targets.chosen.map(({ path, text }) => reviewOf(run, { path, text, waivers: present(waiversOf.get(path)) }, id).asked());
  if (dryRun) return { runs: dryRuns(prompts, times ?? 1), calls: 0 };
  const tooLarge = prompts.filter(({ characters }) => characters > config.maxChars).map(({ ask, characters }) => {
    const message = `the prompt for ${id} holds ${characters} characters; reviewer.max_chars is ${config.maxChars}`;
    const next = `try ${id} on a smaller file, or ${raiseStep('max_chars', config.from)}`;
    return errorItem('too-large-to-review', message, { file: ask.file, next });
  });
  if (tooLarge.length > 0) throw new Stop(tooLarge);
  return callRuns(context, { prompts, times: times ?? 1, config, maxCalls, severity });
}
