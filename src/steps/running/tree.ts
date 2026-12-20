import type { StepRecord } from '../../adapters/machine/step-record.js';
import { ownersOf } from '../../adapters/readers/owners.js';
import { wholeTree } from '../../adapters/readers/whole-tree.js';
import type { WholeTree } from '../../adapters/readers/whole-tree.js';
import type { Read } from '../../core/law/typing.js';

export interface TreeAsked {
  root: string;
  files: string[];
  read: Read;
}

export function treeOfFile(record: StepRecord, { root, files, read }: TreeAsked, file: { path: string; text: string }): Promise<WholeTree> {
  return wholeTree({ root, files, record, ...ownersOf(files, read, []) }, file);
}
