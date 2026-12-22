import type { FindingBudget } from '../rule-answers/budget.js';
import type { CopyOfRules, NameOf } from '../rule-answers/outcome-error.js';
import type { RuleFile, RuleOutcome } from '../rule-answers/shapes.js';
import type { TreeAnswer, UsesAnswer } from '../../protocol/flat-tree.js';
import type { Asked, Entry } from '../../protocol/runner-messages.js';

export type Serve = (what: Asked, file: RuleFile) => Promise<TreeAnswer | UsesAnswer<unknown>>;

export interface RuleRun {
  root: string;
  rule: string;
  ruleFile: string;
  files: RuleFile[];
  filesOf: Map<string, string[]>;
  timeoutMs?: number;
  budget?: FindingBudget;
  signal?: AbortSignal;
  serve?: Serve;
  entry?: Entry;
  shared?: boolean;
  quiet?: boolean;
  giveUp?: AbortSignal;
}

export interface RuleTask {
  run: RuleRun;
  notStarted?: () => RuleOutcome | null;
}

export interface Deadline {
  signal: AbortSignal;
  clear(): void;
}

export interface RulesDoor {
  runRule(run: RuleRun): Promise<RuleOutcome>;
  runRules(tasks: RuleTask[], limit?: number): Promise<RuleOutcome[]>;
  rulesDeadline(): Deadline;
  runnerProblem(root: string): string | null;
  linksOut(root: string, top: string, links: { name: string; bytes: Buffer }[]): { path: string; target: string }[];
  copyOfRules(folder: string, ref: string, again: string, nameOf?: NameOf): CopyOfRules;
}
