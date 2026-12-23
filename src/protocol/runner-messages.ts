import type { TreeAnswer, UsesAnswer } from './flat-tree.js';

export type Entry = 'check' | 'companion';

export type Asked = 'tree' | 'uses';

// What a rule about the whole project asks of one of its files. It gets no text with the list.
export type AskedOfProject = Asked | 'read';

export type TextAnswer = { text: string; absent: null } | { text: null; absent: 'binary' };

// Every file of the repository, each with the place of its type in ids, or -1 for one without a type.
export interface ProjectList {
  paths: string[];
  ids: string[];
  typeAt: Int32Array<ArrayBuffer>;
}

// The first way a rule had to read files of its own.
export interface Reads {
  // Once it was loaded, whatever it judges, or only from a call on.
  when: 'load' | 'call';
  // What the rule reached, such as node:fs, and the module of the rule that reached it, where the runner could tell.
  what: string;
  by: string | null;
}

export interface CallFile {
  path: string;
  type: string | null;
  text: string;
  lines: string[];
}

export interface AnswerLimits {
  messageChars: number;
  findings: number;
  chars: number;
}

export interface MissingImport {
  specifier: string;
  url: string | null;
  parent: string | null;
}

export type ToRunner =
  | { kind: 'types'; filesOf: Map<string, string[]> }
  | { kind: 'load'; file: string; rule: string; entry: Entry; limits: AnswerLimits }
  | { kind: 'listed'; list: ProjectList }
  | { kind: 'call'; file: CallFile }
  | { kind: 'project' }
  | { kind: 'answer'; id: number; value: TreeAnswer | UsesAnswer<unknown> | TextAnswer }
  | { kind: 'finish' };

export type FromRunner =
  | { kind: 'ready' }
  | { kind: 'loaded' }
  | { kind: 'load-failed'; message: string; missing?: MissingImport }
  | { kind: 'background'; message: string; load: boolean }
  | { kind: 'threw'; message: string }
  | { kind: 'uncloneable'; message: string }
  | { kind: 'too-long'; count: number; left: boolean }
  | { kind: 'too-many'; count: number; chars: number; left: boolean }
  | { kind: 'result'; value: unknown; left: boolean }
  // at is the place of the file in the list, where the rule is about the whole project.
  | { kind: 'ask'; id: number; what: AskedOfProject; at?: number }
  | { kind: 'finished'; clean: boolean; reads: Reads | null };

const TO_RUNNER: string[] = ['types', 'listed', 'load', 'call', 'project', 'answer', 'finish'] satisfies ToRunner['kind'][];

const FROM_RUNNER: string[] = [
  'ready',
  'loaded',
  'load-failed',
  'background',
  'threw',
  'uncloneable',
  'too-long',
  'too-many',
  'result',
  'ask',
  'finished',
] satisfies FromRunner['kind'][];

function isOfKind(message: unknown, kinds: string[]): boolean {
  if (typeof message !== 'object' || message === null) return false;
  const { kind } = message as { kind?: unknown };
  return typeof kind === 'string' && kinds.includes(kind);
}

export function readToRunner(message: unknown): ToRunner | null {
  return isOfKind(message, TO_RUNNER) ? (message as ToRunner) : null;
}

function isCount(value: unknown): boolean {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

// Whether a message holds what the tool reads of its kind.
function isWhole(read: FromRunner): boolean {
  if (read.kind === 'ask') return ['tree', 'uses', 'read'].includes(read.what) && (read.at === undefined || isCount(read.at));
  if (read.kind === 'too-long') return isCount(read.count);
  if (read.kind === 'too-many') return isCount(read.count) && read.count > 0 && (read.chars === undefined || isCount(read.chars));
  if (read.kind === 'background' || read.kind === 'threw' || read.kind === 'uncloneable' || read.kind === 'load-failed') return typeof read.message === 'string';
  return true;
}

// A rule shares the channel with its runner and can write to it what it likes, so a message the runner never sends is null.
export function readFromRunner(message: unknown): FromRunner | null {
  if (!isOfKind(message, FROM_RUNNER)) return null;
  const read = message as FromRunner;
  if (!isWhole(read)) return null;
  if (read.kind === 'too-many') return { ...read, chars: read.chars ?? 0 };
  if (read.kind === 'finished') return { ...read, reads: readsIn(read.reads) };
  if (read.kind !== 'load-failed') return read;
  const missing = missingImport(read.missing);
  return { kind: read.kind, message: read.message, ...(missing === undefined ? {} : { missing }) };
}

// An answer that does not say it did not read counts as one that did.
function readsIn(value: unknown): Reads | null {
  if (value === null) return null;
  const { when, what, by } = (value ?? {}) as Record<string, unknown>;
  return { when: when === 'load' ? 'load' : 'call', what: typeof what === 'string' ? what : 'a file', by: typeof by === 'string' ? by : null };
}

function missingImport(value: unknown): MissingImport | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { specifier, url, parent } = value as Record<string, unknown>;
  if (typeof specifier !== 'string' || (url !== null && typeof url !== 'string')) return undefined;
  return parent === null || typeof parent === 'string' ? { specifier, url, parent } : undefined;
}
