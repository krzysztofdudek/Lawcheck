import type { Read, TypedFile } from '../law/typing.js';
import type { ErrorItem } from '../report/shapes.js';
import type { ReadInPart } from '../uses/not-read.js';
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
  // The language the type of the file names, for a file whose name shows none.
  languageOf?: (path: string) => string | null;
}

export interface ToReadForUses {
  path: string;
  view: ScriptView | null;
}

// A configuration file a reader could not read, or the project of Swift files whose modules no file it reads names.
export interface UnreadableConfig {
  what: 'config' | 'modules';
  file: string;
  line: number | null;
  message: string;
}

export interface UsesFound {
  uses: Map<string, Use[]>;
  // The files among them whose uses were not all followed, and why.
  inPart: Map<string, ReadInPart>;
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

// The files are one state of the repository, such as the work tree, and read gives their texts in that state.
export interface ToOpen extends FilesRead {
  grammarDir?: string;
  // The most threads that parse; the reader takes what the machine has room for when nothing is said.
  threads?: number;
}

// The reader of one state of the repository, opened once for a run. It keeps the names the files declare, and what it read of the settings the uses go through.
export interface OpenReader {
  // Said before the rules of a portion run: the files whose uses the run reads after them, so one parse gives the tree and the uses.
  expectUses(paths: string[]): void;
  // The trees and the uses a rule asks for, kept for every rule until letGo.
  serve: Reads;
  uses(files: ToReadForUses[]): Promise<ReadOutcome>;
  ownerOf(path: string): string | undefined;
  // Called when a portion is judged: its texts, trees and uses go.
  letGo(): void;
}

export interface ReadersDoor {
  // How many grammars the languages are read with.
  grammars: number;
  loadGrammars(grammarDir?: string): Promise<ErrorItem | null>;
  siblingsOf(files: string[]): Siblings;
  readerOf(path: string, text: string, siblings: Siblings, declared?: string | null): Reader;
  open(files: ToOpen): OpenReader;
  wholeTree(files: FilesRead, file: RuleFileText): Promise<WholeTree>;
}
