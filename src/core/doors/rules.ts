import type { FindingBudget } from '../rule-answers/budget.js';
import type { CopyOfRules, NameOf } from '../rule-answers/outcome-error.js';
import type { RuleFile, RuleOutcome } from '../rule-answers/shapes.js';
import type { TreeAnswer, UsesAnswer } from '../../protocol/flat-tree.js';
export type { ProjectList } from '../../protocol/runner-messages.js';
import type { Asked, AskedOfProject, Entry, ProjectList, TextAnswer } from '../../protocol/runner-messages.js';

export type Serve = (what: Asked, file: RuleFile) => Promise<TreeAnswer | UsesAnswer<unknown>>;

export interface Sized {
  path: string;
  chars: number;
}

export interface ServingProject {
  // Runs the read itself, whose time is no rule's. The wait for the turn is not in it.
  reading: <T>(read: () => Promise<T>) => Promise<T>;
  // Ends once no other rule runs beside this one, for a file so long that one runner at a time may hold it.
  alone: () => Promise<void>;
  // Whether the rule that asked has ended, so nobody waits for the answer.
  isOver: () => boolean;
  // Ends once the answer has left the process, so whoever serves holds one answer at a time.
  deliver: (value: ProjectAnswer, of: Sized) => Promise<void>;
}

// Answers one ask about one file of the list.
export type ServeProject = (what: AskedOfProject, at: number, serving: ServingProject) => Promise<void>;

export type ProjectAnswer = TreeAnswer | UsesAnswer<unknown> | TextAnswer;

export interface ProjectRun {
  list: ProjectList;
  isListed: (path: string) => boolean;
  serve: ServeProject;
}

export interface RuleRun {
  root: string;
  rule: string;
  ruleFile: string;
  // Empty for a rule about the whole project, which has its one call from project.
  files: RuleFile[];
  project?: ProjectRun;
  filesOf: Map<string, string[]>;
  timeoutMs?: number;
  budget?: FindingBudget;
  signal?: AbortSignal;
  serve?: Serve;
  entry?: Entry;
  shared?: boolean;
  quiet?: boolean;
  giveUp?: AbortSignal;
  // Ends every other rule that runs beside this one.
  alone?: () => Promise<void>;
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
