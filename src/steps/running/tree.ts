import type { ReadersDoor, RuleFileText, WholeTree } from '../../core/doors/readers.js';
import type { Read, TypedFile } from '../../core/law/typing.js';

export interface TreeAsked {
  root: string;
  files: string[];
  read: Read;
  // The file with its type, where the type may say its language.
  typed: TypedFile[];
}

export function treeOfFile(readers: ReadersDoor, { root, files, read, typed }: TreeAsked, file: RuleFileText): Promise<WholeTree> {
  return readers.wholeTree({ root, files, read, typed }, file);
}
