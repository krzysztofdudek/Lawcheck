import type { FlatTree } from './flat-tree.js';

export interface ParseStart {
  grammarDir: string;
}

// What to take from the tree of a file beside the tree itself. The file is named as git lists it, and its language as the readers do.
export interface Wanted {
  file: string;
  language: string;
  uses: boolean;
  declarations: boolean;
}

export interface ParseJob {
  id: number;
  path: string;
  content: string;
  language?: string;
  tree: boolean;
  wanted?: Wanted;
}

// What a C# file says for its whole project.
export type GlobalFacts = { globalPrefixes: string[]; globalAliases: [string, string][]; globalStatics: string[] };

// The names a file declares.
export interface Declared {
  keys: string[];
  csharp: GlobalFacts | null;
}

// The uses come as the bytes of v8.serialize, which take far less room than the objects they stand for.
export interface ParseAnswer {
  id: number;
  tree: FlatTree | null;
  names?: Declared;
  uses?: Uint8Array<ArrayBuffer>;
  failed?: string;
  parserFull?: true;
}

export function readParseStart(data: unknown): ParseStart {
  return data as ParseStart;
}

export function readParseJob(message: unknown): ParseJob {
  return message as ParseJob;
}

export function readParseAnswer(message: unknown): ParseAnswer {
  return message as ParseAnswer;
}

export function readLargeAnswer(message: unknown): ParseAnswer {
  return message as ParseAnswer;
}

export function threadPort<Port>(port: Port | null): Port {
  if (port === null) throw new Error('this module runs in a worker thread only');
  return port;
}
