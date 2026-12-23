import type { OpenReader, ReadersDoor, ToOpen } from '../../../core/doors/readers.js';
import type { Law } from '../../../core/law/law.js';
import { filesOfTypes } from '../../../core/law/typing.js';
import type { TypedFile } from '../../../core/law/typing.js';
import type { Source } from './texts.js';

// What the rules of a run see: one state of the repository, opened once and read portion by portion.
export interface RuleView extends Source {
  root: string;
  files: string[];
  listed: Set<string>;
  filesOf: Map<string, string[]>;
  reader: OpenReader;
}

export interface Viewed extends Omit<ToOpen, 'typed'> {
  law: Law;
}

export function ruleView(readers: ReadersDoor, { root, law, files, read, ...options }: Viewed, typed: TypedFile[]): RuleView {
  const reader = readers.open({ root, files, read, typed, ...options });
  return { root, files, listed: new Set(files), read, filesOf: filesOfTypes(typed, law), reader, letGo: () => reader.letGo() };
}
