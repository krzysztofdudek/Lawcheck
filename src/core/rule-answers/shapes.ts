import type { TypeDef } from '../law/law.js';

export interface RuleFile {
  path: string;
  type: TypeDef | null;
  text: string;
  lines: string[];
}

export interface RawFinding {
  rule: string;
  file: string;
  line?: number;
  message: string;
}

export interface MissingImport {
  specifier: string;
  url: string | null;
  parent: string | null;
}

export type Crash = { crash: string; missing?: MissingImport };

export type RuleFailure = Crash | { broken: string } | { slow: string };

export type RuleOutcome = { findings: RawFinding[]; paths?: Map<string, string[]> } | RuleFailure;
