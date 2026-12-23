import { join } from 'node:path';
import type { OpenRunners, RuleTask } from '../../../core/doors/rules.js';
import { RULES_DIR } from '../../../core/report/paths.js';
import type { FindingBudget } from '../../../core/rule-answers/budget.js';
import { findingAsGiven, outcomeError, slowMessage } from '../../../core/rule-answers/outcome-error.js';
import type { CopyOfRules } from '../../../core/rule-answers/outcome-error.js';
import type { RawFinding, RuleFile, Reads } from '../../../core/rule-answers/shapes.js';
import { STEP } from './faults.js';
import type { Faults } from './faults.js';
import type { RuleView } from './script-view.js';
import { present } from '../../../core/text/present.js';

export interface BoundRule<F extends { path: string } = RuleFile> {
  rule: string;
  files: F[];
}

export function boundTo<F extends { path: string; rules: string[] }>(rules: Iterable<string>, files: F[]): BoundRule<F>[] {
  const bound = [...rules].map((rule) => ({ rule, files: files.filter((file) => file.rules.includes(rule)) }));
  return bound.filter((one) => one.files.length > 0);
}

// What the rules of a run share from its first portion to its last. The caller first makes sure the runners can keep their limits (guardRunner).
export interface RulesRun {
  view: RuleView;
  runners: OpenRunners;
  // The folder that holds .lawcheck/rules/, which under --law-from is a copy of the commit's.
  modules: string;
  copy?: CopyOfRules;
  // The end of the time the script rules and the companions share.
  signal: AbortSignal;
  faults: Faults;
  // Takes each rule that can read files of its own whatever it judges.
  reading?: Map<string, Reads>;
}

export function ruleFileOf(rule: string): string {
  return `${RULES_DIR}${rule}.mjs`;
}

function taskOf({ view, modules, signal }: RulesRun, { rule, files }: BoundRule, budget: FindingBudget): RuleTask {
  const { root, filesOf, reader } = view;
  return {
    run: { root, rule, ruleFile: join(modules, ruleFileOf(rule)), files, filesOf, budget, signal, serve: reader.serve(files, `the script rule ${rule}`) },
    notStarted: () => (signal.aborted ? { slow: slowMessage('not started') } : null),
  };
}

// The budget counts the findings of the script rules alone, over every portion.
export async function runScripts(run: RulesRun, bound: BoundRule[], budget: FindingBudget): Promise<RawFinding[]> {
  const { faults, runners } = run;
  const left = bound.filter(({ rule }) => !faults.hasFailed(STEP.rules, rule));
  const ran = await runners.judge(left.map((one) => taskOf(run, one, budget)));
  const raw: RawFinding[] = [];
  for (const [at, { rule }] of left.entries()) {
    const outcome = present(ran[at]);
    if ('findings' in outcome) {
      if (outcome.reads?.when === 'load') run.reading?.set(rule, outcome.reads);
      for (const finding of outcome.findings) raw.push(findingAsGiven(finding, run.copy));
    } else faults.ofRule(STEP.rules, rule, outcomeError(ruleFileOf(rule), outcome, run.copy));
  }
  if (budget.passed()) faults.stopAfter(STEP.rules);
  return raw;
}
