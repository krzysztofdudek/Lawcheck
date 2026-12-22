import type { ReadersDoor } from '../../core/doors/readers.js';
import type { ErrorItem } from '../../core/report/shapes.js';

export interface GrammarsTried {
  count: number;
  failure: ErrorItem | null;
}

export async function tryGrammars(readers: ReadersDoor, grammarDir?: string): Promise<GrammarsTried> {
  return { count: readers.languages.length, failure: await readers.loadGrammars(grammarDir) };
}
