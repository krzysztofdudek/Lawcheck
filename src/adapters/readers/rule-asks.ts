import type { StepRecord } from '../machine/step-record.js';
import type { Siblings, Owners } from '../../core/doors/readers.js';
import type { Runes } from './runes.js';
import type { Founds } from './founds.js';
import type { ReaderThreads } from './threads.js';
import type { Turns } from './turns.js';

export interface RuleReadsInput extends Owners {
  root: string;
  files: string[];
  record: StepRecord;
  grammarDir?: string;
  treeBytes?: number;
  threads?: number;
  threadBytes?: number;
  threadsFrom?: number;
}

// What the reads of a run share, whichever rule asks.
export interface Reading {
  input: RuleReadsInput;
  runes: Runes;
  siblings: Siblings;
  turns: Turns;
  // Null when the readers cannot cross to a thread.
  threads: ReaderThreads | null;
  founds: Founds;
}
