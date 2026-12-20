import type { ReadersDoor, RuleFileText, WholeTree } from '../../core/doors/readers.js';
import type { Read } from '../../core/law/typing.js';

export interface TreeAsked {
  root: string;
  files: string[];
  read: Read;
}

export function treeOfFile(readers: ReadersDoor, { root, files, read }: TreeAsked, file: RuleFileText): Promise<WholeTree> {
  return readers.wholeTree({ root, files, read, typed: [] }, file);
}
