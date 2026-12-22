import { Stop } from '../../../core/report/errors.js';
import { tooManyAt } from '../../../core/rule-answers/budget.js';
import type { FindingBudget } from '../../../core/rule-answers/budget.js';
import { points } from '../../../core/text/numbers.js';
import { comparePaths } from '../../../core/text/order.js';
import { present } from '../../../core/text/present.js';

// Every step of a run spends one budget of findings, and the file at which it runs out is the one the error names, so the order of the steps is part of what a run says.
export function spendAt(budget: FindingBudget, path: string, messages: string[], calls = 0): void {
  let chars = 0;
  for (const message of messages) chars += points(message);
  if (budget.addAt(messages.length, chars)) throw new Stop([tooManyAt(path, budget)], calls);
}

export function spendByFile(budget: FindingBudget, items: { file: string; message: string }[]): void {
  const byFile = new Map<string, string[]>();
  for (const { file, message } of items) {
    const own = byFile.get(file);
    if (own === undefined) byFile.set(file, [message]);
    else own.push(message);
  }
  for (const path of [...byFile.keys()].sort(comparePaths)) spendAt(budget, path, present(byFile.get(path)));
}
