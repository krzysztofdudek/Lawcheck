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

// The time the script rules of a run share. It counts only while during runs its work.
export interface RulesTime {
  signal: AbortSignal;
  during<T>(work: () => Promise<T>): Promise<T>;
}

// The runners of a run. They stay between two calls of judge, so a rule that judges one portion after another starts no process for each.
export interface OpenRunners {
  judge(tasks: RuleTask[]): Promise<RuleOutcome[]>;
  close(): Promise<void>;
}

export interface RulesDoor {
  runRule(run: RuleRun): Promise<RuleOutcome>;
  open(limit?: number): OpenRunners;
  rulesTime(): RulesTime;
  runnerProblem(root: string): string | null;
  linksOut(root: string, top: string, links: { name: string; bytes: Buffer }[]): { path: string; target: string }[];
  copyOfRules(folder: string, ref: string, again: string, nameOf?: NameOf): CopyOfRules;
}
