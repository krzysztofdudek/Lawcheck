import type { FilesRead, ReadersDoor } from '../../core/doors/readers.js';
import type { StepRecord } from '../machine/step-record.js';
import { readerOf, siblingsOf } from './choose-reader.js';
import { LANGUAGES, loadGrammars } from './grammars.js';
import { ownersOf } from './owners.js';
import { readUses } from './read-uses.js';
import type { RuleReadsInput } from './rule-asks.js';
import { ruleReads } from './rule-reads.js';
import { wholeTree } from './whole-tree.js';

function readsOf(record: StepRecord, { root, files, read, typed, cacheWrites }: FilesRead): RuleReadsInput {
  return { root, files, record, cacheWrites, ...ownersOf(files, read, typed) };
}

export function readersDoor(record: StepRecord): ReadersDoor {
  return {
    languages: LANGUAGES,
    loadGrammars: (grammarDir) => loadGrammars(grammarDir),
    siblingsOf,
    readerOf: (path, text, siblings) => readerOf(path, text, siblings),
    ownersOf,
    readUses: (input) => readUses({ ...input, record }),
    ruleReads: (files) => ruleReads(readsOf(record, files)),
    wholeTree: (files, file) => wholeTree(readsOf(record, files), file),
  };
}
