import type { Read, TypedFile } from '../law/typing.js';
import type { ErrorItem } from '../report/shapes.js';
import type { Answer, Use } from '../uses/use.js';
import type { Absent, FlatNode, TreeAnswer, UsesAnswer } from '../../protocol/flat-tree.js';
import type { Asked } from '../../protocol/runner-messages.js';

export interface ScriptView {
  language: string;
  parsePath: string;
  content: string;
}

export type Reader = { reader: false } | { reader: true; view: ScriptView | null };

export type Siblings = (path: string) => string[];

export interface Owners {
  bytes: Read;
  ownerOf: (path: string) => string | undefined;
  typeOf: (path: string) => string | null;
}

export interface UsesInput {
  root: string;
  files: string[];
  bytes: Read;
  ownerOf: (path: string) => string | undefined;
  read: { path: string; view: ScriptView | null }[];
  grammarDir?: string;
  cacheWrites?: boolean;
}

export interface Skipped {
  path: string;
  bytes: number;
  uses: boolean;
}

export interface UnreadableConfig {
  file: string;
  line: number | null;
  message: string;
}

export interface UsesFound {
  uses: Map<string, Use[]>;
  skipped: Skipped[];
  unreadable: UnreadableConfig[];
}

export type ReadOutcome = UsesFound | { error: ErrorItem };

export interface WholeTree {
  language: string | null;
  absent: Absent | null;
  nodes: FlatNode[] | null;
}

export type RuleUse = { line: number; type?: string | null } & Answer;

export type RuleUses = UsesAnswer<RuleUse>;

export interface RuleFileText {
  path: string;
  text: string;
}

export type Serve = (what: Asked, file: RuleFileText) => Promise<TreeAnswer | RuleUses>;

export type Reads = (bound: RuleFileText[], asker?: string) => Serve;

export interface FilesRead {
  root: string;
  files: string[];
  read: Read;
  typed: TypedFile[];
  // False for a command that writes nothing in the repository.
  cacheWrites?: boolean;
}

export interface ReadersDoor {
  languages: readonly string[];
  loadGrammars(grammarDir?: string): Promise<ErrorItem | null>;
  siblingsOf(files: string[]): Siblings;
  readerOf(path: string, text: string, siblings: Siblings): Reader;
  ownersOf(files: string[], read: Read, typed: TypedFile[]): Owners;
  readUses(input: UsesInput): Promise<ReadOutcome>;
  ruleReads(files: FilesRead): Reads;
  wholeTree(files: FilesRead, file: RuleFileText): Promise<WholeTree>;
}
