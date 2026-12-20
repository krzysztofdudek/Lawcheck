import type { ReadersDoor, ReadOutcome, UsesInput } from '../../core/doors/readers.js';
import type { Read, TypedFile } from '../../core/law/typing.js';
import type { ErrorItem } from '../../core/report/shapes.js';

export interface GrammarsTried {
  count: number;
  failure: ErrorItem | null;
}

export async function tryGrammars(readers: ReadersDoor, grammarDir?: string): Promise<GrammarsTried> {
  return { count: readers.languages.length, failure: await readers.loadGrammars(grammarDir) };
}

export interface UsesTried {
  root: string;
  files: string[];
  read: Read;
  typed: TypedFile[];
  toRead: UsesInput['read'];
  grammarDir?: string;
}

export function tryUses(readers: ReadersDoor, { root, files, read, typed, toRead, grammarDir }: UsesTried): Promise<ReadOutcome> {
  const { bytes, ownerOf } = readers.ownersOf(files, read, typed);
  const grammars = grammarDir === undefined ? {} : { grammarDir };
  return readers.readUses({ root, files, bytes, ownerOf, read: toRead, cacheWrites: false, ...grammars });
}
