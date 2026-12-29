import { firstLine } from '../text/lines.js';
import { count, mib } from '../text/numbers.js';
import type { ErrorCode } from './codes.js';
import { FILE_TEXT_BYTES, STEP_MS } from './limits.js';
import { lessOfAll, moreMemory, thenAgain, thenCheck, withoutFile } from './next-steps.js';
import type { MemoryRoom } from './next-steps.js';
import { LAW } from './paths.js';
import type { ErrorItem } from './shapes.js';

export class Internal extends Error {}

export class Stop extends Error {
  constructor(readonly errors: ErrorItem[], readonly calls = 0) {
    super(errors[0]?.message ?? 'stopped');
  }
}

// Where an error stands and what to do about it. A next of null or undefined leaves the default step of the code.
export interface At {
  file?: string | null;
  line?: number | null;
  next?: string | null;
  command?: string;
}

// The codes whose stated fact is written by a builder of their own below, so no error of theirs is written twice.
type OwnBuilder = 'file-unreadable' | 'file-unwritable' | 'law-invalid' | 'rule-missing-file' | 'stopped';

function item(code: ErrorCode, message: string, { file = null, line = null, next, command }: At): ErrorItem {
  return { code, file, line, message, ...(next == null ? {} : { next }), ...(command === undefined ? {} : { command }) };
}

export function errorItem(code: Exclude<ErrorCode, OwnBuilder>, message: string, at: At = {}): ErrorItem {
  return item(code, message, at);
}

// beside names the files read together with this one when the read cannot tell which of them changed.
export function fileChanged(file: string, beside: string[] = []): ErrorItem {
  const which = beside.length === 0 ? 'the file' : `the file, or one that goes into its prompt (${beside.join(', ')}),`;
  return errorItem('file-changed', `${which} changed while the run read it`, { file });
}

export function fileUnreadable(file: string, cause: string, { next, also }: { next?: string | null; also?: string } = {}): ErrorItem {
  return item('file-unreadable', `the file cannot be read (${cause})${also === undefined ? '' : `; ${also}`}`, { file, next });
}

export function fileUnwritable(file: string | null, said: { cause: string } | { message: string }, next?: string | null): ErrorItem {
  return item('file-unwritable', 'cause' in said ? `cannot be written (${said.cause})` : said.message, { file, next });
}

export function lawInvalid(line: number | null, message: string): ErrorItem {
  return item('law-invalid', message, { file: LAW, line });
}

interface Versions {
  written: string;
  running: string;
  said?: string;
}

export function lawNewer(line: number, unknown: string, { written, running, said = '' }: Versions): ErrorItem {
  const message = `this Lawcheck, ${running}, does not know '${unknown}'; the law is written for ${written}${said}`;
  const next = thenCheck(`update Lawcheck to ${written} or later`);
  return { ...item('law-invalid', message, { file: LAW, line, next }), why: 'an older Lawcheck cannot judge by a newer law' };
}

export function ruleMissingFile(line: number, message: string, next?: string): ErrorItem {
  return item('rule-missing-file', message, { file: LAW, line, next });
}

export function stoppedBy(signal: string): ErrorItem {
  return item('stopped', `stopped by ${signal}`, {});
}

// The next step reads the step from the end of the message.
export function stepTooSlow(what: string, file: string | null): ErrorItem {
  return errorItem('step-too-slow', `one step of the run took more than ${STEP_MS / 1000} seconds without an end: ${what}`, { file });
}

// Node gives the JavaScript of each of its threads a part of the memory, small in a small container or where NODE_OPTIONS says so, and ends the thread that needs more.
export function heapFull(what: string, file: string | null): ErrorItem {
  const more = 'give Node more memory (NODE_OPTIONS=--max-old-space-size)';
  const next = thenAgain(file === null ? lessOfAll(what, more) : withoutFile(file, what, more), 'check');
  return errorItem('memory-too-large', `the run passed the memory Node gives its JavaScript while ${what}`, { file, next });
}

// withoutFile and moreMemory of next-steps.ts write leaving a file out of the check, and raising memory, as the user's decision: "ask the user to …".
// A parser has a limit of its own, which no setting moves.
export function parserFull(what: string, file: string): ErrorItem {
  const message = `the parser reached the 2048 MiB of memory it can use while ${what}`;
  return errorItem('memory-too-large', message, { file, next: thenAgain(withoutFile(file, what), 'check') });
}

export function tooManyLines(what: string, file: string, { lines, room }: { lines: number; room: MemoryRoom }): ErrorItem {
  const message = `the list of its ${count(lines)} lines would pass the ${mib(room.bound)} of memory the run may hold while ${what}`;
  return errorItem('memory-too-large', message, { file, next: thenAgain(withoutFile(file, what, moreMemory(room)), 'check') });
}

export function tooManyNodes(what: string, file: string, nodes: number): ErrorItem {
  const message = `the ${count(nodes)} nodes of its syntax tree would take more memory than the system has left while ${what}`;
  return errorItem('memory-too-large', message, { file, next: thenAgain(withoutFile(file, what, 'free memory on this machine'), 'check') });
}

export function isHeapFull(error: unknown): boolean {
  return codeOf(error) === 'ERR_WORKER_OUT_OF_MEMORY';
}

export function usage(message: string): Stop {
  return new Stop([errorItem('usage', message)]);
}

export function internalError(error: unknown): ErrorItem {
  return errorItem('internal', firstLine(error) || 'an error with no message was thrown');
}

export class FileTooLarge extends Error {
  constructor(
    readonly path: string,
    readonly bytes: number,
    readonly most: number,
  ) {
    super(`${path} holds ${count(bytes)} bytes, more than the ${count(most)} it may hold`);
  }
}

function tooLargeError({ path, bytes, most }: FileTooLarge): ErrorItem {
  // A file of Lawcheck's own is in no type, and may hold less than a file of the code.
  const own = most < FILE_TEXT_BYTES ? { next: thenCheck(`make ${path} hold at most ${count(most)} bytes`) } : {};
  return errorItem('file-too-large', `the file holds ${count(bytes)} bytes, more than the ${count(most)} a file read as text may hold`, { file: path, ...own });
}

export class FileChanged extends Error {
  constructor(readonly path: string) {
    super(`${path} changed while the run read it`);
  }
}

export class NotRegular extends Error {
  constructor(readonly path: string) {
    super(`${path} is no regular file`);
  }
}

// The code of a failure of Node, such as ENOENT.
export function codeOf(error: unknown): string | undefined {
  const code: unknown = typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined;
  return code === undefined || code === null ? undefined : String(code);
}

export function readError(path: string, error: unknown): ErrorItem {
  if (error instanceof FileChanged) return fileChanged(path);
  if (error instanceof NotRegular) return fileUnreadable(path, 'it is no regular file');
  if (error instanceof FileTooLarge) return tooLargeError(error);
  return fileUnreadable(path, codeOf(error) ?? 'the system gave no error code');
}

export function readFailure(error: unknown): string {
  if (error instanceof FileTooLarge) return `it holds more than ${mib(error.most)}`;
  if (error instanceof NotRegular) return 'it is no regular file';
  return codeOf(error) ?? 'the system gave no error code';
}
