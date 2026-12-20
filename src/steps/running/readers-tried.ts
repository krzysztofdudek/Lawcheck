import type { StepRecord } from '../../adapters/machine/step-record.js';
import { LANGUAGES, loadGrammars } from '../../adapters/readers/grammars.js';
import { ownersOf } from '../../adapters/readers/owners.js';
import { readUses } from '../../adapters/readers/read-uses.js';
import type { ReadInput, ReadOutcome } from '../../adapters/readers/read-uses.js';
import type { Read, TypedFile } from '../../core/law/typing.js';
import type { ErrorItem } from '../../core/report/shapes.js';

export interface GrammarsTried {
  count: number;
  failure: ErrorItem | null;
}

export async function tryGrammars(grammarDir?: string): Promise<GrammarsTried> {
  return { count: LANGUAGES.length, failure: await loadGrammars(grammarDir) };
}

export interface UsesTried {
  root: string;
  files: string[];
  read: Read;
  typed: TypedFile[];
  toRead: ReadInput['read'];
  grammarDir?: string;
}

// Reads the uses as check would, and keeps none of what it read.
export function tryUses(record: StepRecord, { root, files, read, typed, toRead, grammarDir }: UsesTried): Promise<ReadOutcome> {
  const { bytes, ownerOf } = ownersOf(files, read, typed);
  const grammars = grammarDir === undefined ? {} : { grammarDir };
  return readUses({ root, files, bytes, ownerOf, record, read: toRead, cacheWrites: false, ...grammars });
}
