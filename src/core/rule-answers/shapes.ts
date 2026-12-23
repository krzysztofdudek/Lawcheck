import type { MissingImport, Reads } from '../../protocol/runner-messages.js';
export type { Reads } from '../../protocol/runner-messages.js';
import type { TypeDef } from '../law/law.js';

export interface RuleFile {
  path: string;
  type: TypeDef | null;
  text: string;
  lines: string[];
}

// The file of a finding of a rule about the whole project that names none. git lists no such path.
export const NO_FILE = '';

export interface RawFinding {
  rule: string;
  file: string;
  line?: number;
  // As the rule wrote it, with {amount} still in its place.
  message: string;
  amount?: number;
}

export type Crash = { crash: string; missing?: MissingImport };

export type RuleFailure = Crash | { broken: string } | { slow: string };

// reads is set for a rule that had a way to read files of its own.
export type RuleOutcome = { findings: RawFinding[]; paths?: Map<string, string[]>; reads?: Reads } | RuleFailure;
