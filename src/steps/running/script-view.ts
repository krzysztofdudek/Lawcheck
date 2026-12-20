import type { StepRecord } from '../../adapters/machine/step-record.js';
import { ownersOf } from '../../adapters/readers/owners.js';
import type { Reads } from '../../adapters/readers/rule-asks.js';
import { ruleReads } from '../../adapters/readers/rule-reads.js';
import type { Law } from '../../core/law/law.js';
import { filesOfTypes } from '../../core/law/typing.js';
import type { Read, TypedFile } from '../../core/law/typing.js';

export interface RuleView {
  root: string;
  files: string[];
  listed: Set<string>;
  read: Read;
  filesOf: Map<string, string[]>;
  serve: Reads;
}

export interface Viewed {
  root: string;
  law: Law;
  files: string[];
  read: Read;
}

export function ruleView(record: StepRecord, { root, law, files, read }: Viewed, typed: TypedFile[]): RuleView {
  const serve = ruleReads({ root, files, record, ...ownersOf(files, read, typed) });
  return { root, files, listed: new Set(files), read, filesOf: filesOfTypes(typed, law), serve };
}
