import type { Answer } from '../../core/uses/use.js';
import type { TreeAnswer, UsesAnswer } from '../../protocol/flat-tree.js';
import type { Asked } from '../../protocol/runner-messages.js';
import type { StepRecord } from '../machine/step-record.js';
import type { Siblings } from './choose-reader.js';
import type { Owners } from './owners.js';
import type { Runes } from './runes.js';
import type { Turns } from './turns.js';

export type RuleUse = { line: number; type?: string | null } & Answer;

export type RuleUses = UsesAnswer<RuleUse>;

export interface RuleFileText {
  path: string;
  text: string;
}

export type Serve = (what: Asked, file: RuleFileText) => Promise<TreeAnswer | RuleUses>;

export type Reads = (bound: RuleFileText[], asker?: string) => Serve;

export interface RuleReadsInput extends Owners {
  root: string;
  files: string[];
  record: StepRecord;
  grammarDir?: string;
  treeBytes?: number;
  threads?: number;
}

// What the reads of a run share, whichever rule asks.
export interface Reading {
  input: RuleReadsInput;
  runes: Runes;
  siblings: Siblings;
  turns: Turns;
}
