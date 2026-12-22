import type { Reads, ReadersDoor } from '../../../core/doors/readers.js';
import type { Law } from '../../../core/law/law.js';
import { filesOfTypes } from '../../../core/law/typing.js';
import type { Read, TypedFile } from '../../../core/law/typing.js';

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
  cacheWrites?: boolean;
}

export function ruleView(readers: ReadersDoor, viewed: Viewed, typed: TypedFile[], writes?: boolean): RuleView {
  const { root, law, files, read } = viewed;
  const cacheWrites = writes ?? viewed.cacheWrites ?? true;
  const serve = readers.ruleReads({ root, files, read, typed, cacheWrites });
  return { root, files, listed: new Set(files), read, filesOf: filesOfTypes(typed, law), serve };
}
