import type { ErrorCode } from './codes.js';

export type Severity = 'error' | 'warning';

export interface ErrorItem {
  code: ErrorCode;
  file: string | null;
  line: number | null;
  message: string;
  next?: string;
  command?: string;
  // In place of the reason the code gives.
  why?: string;
  // What is to be pasted, printed under the next line, one line each.
  lines?: string[];
}

export interface Finding {
  code: string;
  rule: string | null;
  severity: Severity;
  debt: boolean;
  file: string;
  line?: number;
  type: string;
  message: string;
  // Set on a finding of a script rule that gave one.
  amount?: number;
  // For a finding with an amount that the base held too, with a smaller one: that smaller amount.
  before?: number;
  // The message as the text of the base would give it: with {amount} in the place of the number, and without the numbers of lines.
  said?: string;
  // Set for a finding of a rule about the whole project: whether it names a file, or stands at the rule's line of the law.
  project?: 'file' | 'whole';
  why: string;
}

// What a finding is about, as the documents for programs say it.
export function scopeOf({ project }: Pick<Finding, 'project'>): 'project' | 'file' {
  return project === undefined ? 'file' : 'project';
}

export interface WaiverEntry {
  file: string;
  line: number;
  rule: string;
  debt: boolean;
  waived: number;
  reason: string;
  added: boolean | null;
}

export interface Reviews {
  missing: number;
  calls_made: number;
  passes_recorded: number;
}

export interface Unresolved {
  file: string;
  line: number;
  what: string;
  answer: 'ambiguous' | 'none';
  reason: 'unfollowed' | 'unowned' | null;
  candidates: string[];
  debt: boolean;
}

export interface Next {
  command: string | null;
  text: string;
}

// One result line of check --tap: a rule of the law, or a code Lawcheck reports itself.
export interface ResultLine {
  name: string;
  advisory: boolean;
  // Why it judged no file, or null when it did.
  skip: string | null;
}

export interface Report {
  mode: 'change' | 'full' | 'paths';
  base: string | null;
  changed: number;
  findings: Finding[];
  debt: Finding[];
  // The files outside the change whose uses nobody read, and the one warning for each of their types. They break nothing, so they are no debt.
  notRead?: { files: number; findings: Finding[] };
  waivers: WaiverEntry[];
  unresolved?: Unresolved[];
  reviews?: Reviews;
  next?: Next | null;
  lawChanged?: boolean;
  lawChanges?: string[];
  note?: string | null;
  // The folder of --law or the ref of --law-from, or null.
  law?: string | null;
  // Set for check --tap alone, in the order of its lines.
  results?: ResultLine[];
  // The script rules that crashed. The run then ends with exit 2, and the rest of the report is what the other rules found.
  crashes?: { rule: string; error: ErrorItem }[];
}
