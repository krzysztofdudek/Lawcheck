import { errorItem } from '../report/errors.js';
import { RUN_FINDINGS, RUN_MESSAGE_CHARS } from '../report/limits.js';
import { thenCheck, thriftyRule } from '../report/next-steps.js';
import { RULES_DIR } from '../report/paths.js';
import type { ErrorItem } from '../report/shapes.js';
import { count, points, withAmount } from '../text/numbers.js';
import type { RawFinding } from './shapes.js';

// The findings the rules of one run return, kept up to the limit and counted past it, so a run that passes it names every rule with its full count.
export class FindingBudget {
  total = 0;
  chars = 0;
  readonly byRule = new Map<string, { count: number; chars: number }>();
  // Those of the rules that are about the whole project.
  readonly ofProject = new Set<string>();

  take(rule: string, into: RawFinding[], findings: RawFinding[] | { count: number; chars: number }): void {
    let taken: { count: number; chars: number };
    if (Array.isArray(findings)) {
      let chars = 0;
      for (const finding of findings) chars += points(withAmount(finding.message, finding.amount));
      taken = { count: findings.length, chars };
    } else taken = findings;
    this.total += taken.count;
    this.chars += taken.chars;
    const own = this.byRule.get(rule) ?? { count: 0, chars: 0 };
    this.byRule.set(rule, { count: own.count + taken.count, chars: own.chars + taken.chars });
    if (Array.isArray(findings) && !this.passed()) for (const finding of findings) into.push(finding);
  }

  passed(): boolean {
    return this.total > RUN_FINDINGS || this.chars > RUN_MESSAGE_CHARS;
  }

  // Counts what the rules about the whole project found in the budget of the run too.
  addProject({ total, chars, byRule, ofProject }: FindingBudget): void {
    this.addAt(total, chars);
    for (const [rule, own] of byRule) this.byRule.set(rule, own);
    for (const rule of ofProject) this.ofProject.add(rule);
  }

  // Findings that are not a rule's, such as a waiver's or a use's, count with the file they are about.
  addAt(count: number, chars: number): boolean {
    this.total += count;
    this.chars += chars;
    return this.passed();
  }
}

// The step for a passed limit that the rules about the whole project fill by more than half: it names the one that found the most.
function projectStep({ total, chars, byRule, ofProject }: FindingBudget): { next?: string } {
  const [by, all] = total > RUN_FINDINGS ? ['count' as const, total] : ['chars' as const, chars];
  const own = [...ofProject].map((rule) => ({ rule, size: byRule.get(rule)?.[by] ?? 0 })).sort((a, b) => b.size - a.size);
  const [most] = own;
  if (most === undefined || own.reduce((sum, { size }) => sum + size, 0) * 2 <= all) return {};
  return { next: thriftyRule(most.rule, 'return fewer findings') };
}

export function tooManyFindings(budget: FindingBudget): ErrorItem[] {
  const all = `the rules of a run may return ${count(RUN_FINDINGS)} findings with ${count(RUN_MESSAGE_CHARS)} characters of message in all, and they returned ${count(budget.total)} with ${count(budget.chars)}`;
  const items: ErrorItem[] = [];
  for (const [rule, own] of budget.byRule) {
    if (own.count === 0) continue;
    const message = `returns ${count(own.count)} findings with ${count(own.chars)} characters of message in this run; ${all}`;
    items.push(errorItem('too-many-findings', message, { file: `${RULES_DIR}${rule}.mjs`, ...projectStep(budget) }));
  }
  return items;
}

export function tooManyAt(path: string, budget: FindingBudget): ErrorItem {
  const held = `${count(RUN_FINDINGS)} findings with ${count(RUN_MESSAGE_CHARS)} characters one run may hold`;
  const message = `brings the findings of this run to ${count(budget.total)} with ${count(budget.chars)} characters of message, more than the ${held}`;
  const next = thenCheck('run lawcheck check <path> on one file at a time and fix what it finds');
  return errorItem('too-many-findings', message, { file: path, next, ...projectStep(budget) });
}
