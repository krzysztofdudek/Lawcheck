import { LANGUAGES } from '../../core/law/languages.js';
import type { FilesRead, ReadersDoor, ToOpen } from '../../core/doors/readers.js';
import type { StepRecord } from '../machine/step-record.js';
import { readerOf, siblingsOf } from './choose-reader.js';
import { loadGrammars } from './grammars.js';
import { ownersOf } from './owners.js';
import { openReader } from './rule-reads.js';
import type { OpenInput } from './rule-reads.js';
import { wholeTree } from './whole-tree.js';

function openInput(record: StepRecord, { root, files, read, typed, ...options }: ToOpen | FilesRead): OpenInput {
  return { root, files, record, ...options, ...ownersOf(files, read, typed) };
}

export function readersDoor(record: StepRecord): ReadersDoor {
  return {
    languages: LANGUAGES,
    loadGrammars: (grammarDir) => loadGrammars(grammarDir),
    siblingsOf,
    readerOf: (path, text, siblings, declared) => readerOf(path, text, siblings, { declared }),
    open: (files) => openReader(openInput(record, files)),
    wholeTree: (files, file) => wholeTree(openInput(record, files), file),
  };
}
