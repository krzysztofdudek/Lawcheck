import type { FlatTree } from './flat-tree.js';

export interface ParseStart {
  grammarDir: string;
}

export interface ParseJob {
  id: number;
  path: string;
  content: string;
  language?: string;
}

export interface ParseAnswer {
  id: number;
  tree: FlatTree | null;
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

export function threadPort<Port>(port: Port | null): Port {
  if (port === null) throw new Error('this module runs in a worker thread only');
  return port;
}
