import type { FlatTree } from './flat-tree.js';

export interface ParseStart {
  grammarDir: string;
}

// What to take from the tree of a file in place of the tree itself. The file is named as git lists it, and its language as the readers do.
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
  wanted?: Wanted;
}

export interface ParseAnswer<Found = unknown> {
  id: number;
  tree: FlatTree | null;
  found?: Found;
  failed?: string;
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

export function readLargeAnswer<Found>(message: unknown): ParseAnswer<Found> {
  return message as ParseAnswer<Found>;
}

export function threadPort<Port>(port: Port | null): Port {
  if (port === null) throw new Error('this module runs in a worker thread only');
  return port;
}
