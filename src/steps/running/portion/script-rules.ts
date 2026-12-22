import { join } from 'node:path';
import type { RulesDoor, RuleTask } from '../../../core/doors/rules.js';
import type { TypedFile } from '../../../core/law/typing.js';
import { Stop } from '../../../core/report/errors.js';
import { RULES_DIR } from '../../../core/report/paths.js';
import type { ErrorItem } from '../../../core/report/shapes.js';
import { FindingBudget, tooManyFindings } from '../../../core/rule-answers/budget.js';
import { outcomeError, slowMessage } from '../../../core/rule-answers/outcome-error.js';
import type { CopyOfRules } from '../../../core/rule-answers/outcome-error.js';
import type { RawFinding, RuleFile } from '../../../core/rule-answers/shapes.js';
import type { RuleView } from './script-view.js';
import { present } from '../../../core/text/present.js';

export interface BoundRule<F extends { path: string } = RuleFile> {
  rule: string;
  files: F[];
}

export function boundTo<F extends TypedFile>(rules: Iterable<string>, files: F[]): BoundRule<F>[] {
  const bound = [...rules].map((rule) => ({ rule, files: files.filter((file) => file.rules.includes(rule)) }));
  return bound.filter((one) => one.files.length > 0);
}

// The caller first makes sure the runner can keep its limits (guardRunner), and the signal ends the time the script rules of the run share.
export interface RulesRun {
  view: RuleView;
  // The folder that holds .lawcheck/rules/, which under --law-from is a copy of the commit's.
  modules: string;
  copy?: CopyOfRules;
  signal: AbortSignal;
}

function ruleFileOf(rule: string): string {
  return `${RULES_DIR}${rule}.mjs`;
}

function taskOf({ view, modules, signal }: RulesRun, { rule, files }: BoundRule, budget: FindingBudget): RuleTask {
  const { root, filesOf, serve } = view;
  return {
    run: { root, rule, ruleFile: join(modules, ruleFileOf(rule)), files, filesOf, budget, signal, serve: serve(files, `the script rule ${rule}`) },
    notStarted: () => (signal.aborted ? { slow: slowMessage('not started') } : null),
  };
}

interface Runners {
  rules: RulesDoor;
}

export async function runScripts({ rules }: Runners, run: RulesRun, bound: BoundRule[], budget: FindingBudget): Promise<RawFinding[]> {
  const ran = await rules.runRules(bound.map((one) => taskOf(run, one, budget)));
  const raw: RawFinding[] = [];
  const crashes: ErrorItem[] = [];
  for (const [at, { rule }] of bound.entries()) {
    const outcome = present(ran[at]);
    if ('findings' in outcome) for (const finding of outcome.findings) raw.push(finding);
    else crashes.push(outcomeError(ruleFileOf(rule), outcome, run.copy));
  }
  if (crashes.length > 0) {
    throw new Stop(crashes);
  }
  if (budget.passed()) throw new Stop(tooManyFindings(budget));
  return raw;
}

export async function runScript({ rules }: Runners, run: RulesRun, one: BoundRule): Promise<RawFinding[]> {
  const budget = new FindingBudget();
  const outcome = await rules.runRule(taskOf(run, one, budget).run);
  if (!('findings' in outcome)) throw new Stop([outcomeError(ruleFileOf(one.rule), outcome, run.copy)]);
  if (budget.passed()) throw new Stop(tooManyFindings(budget));
  return outcome.findings;
}
