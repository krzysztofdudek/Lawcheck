import { errorItem, readError } from '../report/errors.js';
import type { ErrorItem } from '../report/shapes.js';
import { decode } from '../text/lines.js';
import type { Law, TypeDef } from './law.js';

// Reads a file whole. The first bytes alone tell a binary file, so startsBinary leaves the rest unread.
export interface Read {
  (path: string): Uint8Array;
  startsBinary(path: string): boolean;
  // The size the first look found, where the source has it before it reads the file.
  sizeOf?(path: string): number;
}

export interface TypingSource {
  read: Read;
  binaryAt: (path: string) => boolean;
  step: (path: string) => void;
}

export interface TypedFile {
  path: string;
  type: TypeDef;
  rules: string[];
}

function anyPathMatch(path: string, types: TypeDef[]): boolean {
  return types.some((type) => type.matches(path) || anyPathMatch(path, type.types));
}

function names(types: TypeDef[]): string {
  const quoted = types.map((type) => `'${type.id}'`);
  return quoted.length === 2 ? `${quoted[0]} and ${quoted[1]}` : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

export interface Walked {
  chain: TypeDef[];
  stop: TypeDef[];
  byPath: TypeDef[];
}

type Text = string | (() => string);

function textNow(text: Text): string {
  return typeof text === 'string' ? text : text();
}

// A file that does not exist has no text, so the walk stops at the first level where the content of a type would decide. A text given as a function is read only at such a level.
export function walkPath(types: TypeDef[], path: string, text: Text | null = null): Walked {
  const chain: TypeDef[] = [];
  let level = types;
  for (;;) {
    const byPath = level.filter((type) => type.matches(path));
    const stop = text === null ? byPath : byPath.filter((type) => type.content === null || type.content.test(textNow(text)));
    const [only] = stop;
    if (only === undefined || stop.length > 1 || (text === null && only.content !== null)) return { chain, stop, byPath };
    chain.push(only);
    level = only.types;
  }
}

function rulesOf(chain: TypeDef[]): string[] {
  return [...new Set(chain.flatMap((type) => type.rules))];
}

export interface Typing {
  typed: TypedFile[];
  untyped: string[];
  unreadable: ErrorItem[];
  overlaps: ErrorItem[];
}

// What a read threw. A content pattern can throw too while it runs over the text, and that says nothing of the file.
class Unread extends Error {}

function reading<T>(look: () => T): T {
  try {
    return look();
  } catch (error) {
    throw new Unread('a read failed', { cause: error });
  }
}

function readOnce(read: Read, path: string): () => string {
  let text: string | null = null;
  return () => (text ??= decode(reading(() => read(path))));
}

export function typeFiles(paths: string[], law: Law, { read, binaryAt, step }: TypingSource): Typing {
  const typed: TypedFile[] = [];
  const untyped: string[] = [];
  const unreadable: ErrorItem[] = [];
  const overlaps: ErrorItem[] = [];
  for (const path of paths) {
    step(path);
    if (law.ignored.matches(path)) continue;
    const required = law.required.matches(path);
    if (!anyPathMatch(path, law.types)) {
      if (required && isText(path, binaryAt)) untyped.push(path);
      continue;
    }
    let walked: Walked;
    try {
      if (reading(() => read.startsBinary(path))) continue;
      const text = readOnce(read, path);
      walked = walkPath(law.types, path, text);
    } catch (thrown) {
      if (!(thrown instanceof Unread)) throw thrown;
      const { cause: error } = thrown;
      unreadable.push(readError(path, error));
      continue;
    }
    const { chain, stop } = walked;
    const overlapped = stop.length > 1;
    if (overlapped) overlaps.push(errorItem('type-overlap', `the file matches the types ${names(stop)} of one level`, { file: path }));
    const type = chain.at(-1);
    if (type === undefined || overlapped) {
      if (required && !overlapped) untyped.push(path);
      continue;
    }
    typed.push({ path, type, rules: rulesOf(chain) });
  }
  return { typed, untyped, unreadable, overlaps };
}

function isText(path: string, binaryAt: (path: string) => boolean): boolean {
  try {
    return !binaryAt(path);
  } catch {
    // A file whose first bytes cannot be read is named as untyped rather than passed over in silence.
    return true;
  }
}

export function filesOfTypes(typed: TypedFile[], law: Law): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const id of law.byId.keys()) out.set(id, []);
  for (const file of typed) {
    for (let type: TypeDef | null = file.type; type !== null; type = type.parent) out.get(type.id)?.push(file.path);
  }
  for (const list of out.values()) list.sort();
  return out;
}
