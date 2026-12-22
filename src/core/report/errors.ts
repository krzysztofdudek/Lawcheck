import { firstLine } from '../text/lines.js';
import { count, mib } from '../text/numbers.js';
import type { ErrorCode } from './codes.js';
import { FILE_LINES, FILE_TEXT_BYTES, RUN_TEXT_BYTES } from './limits.js';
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

export function ruleMissingFile(line: number, message: string, next?: string): ErrorItem {
  return item('rule-missing-file', message, { file: LAW, line, next });
}

export function stoppedBy(signal: string): ErrorItem {
  return item('stopped', `stopped by ${signal}`, {});
}

export function usage(message: string): Stop {
  return new Stop([errorItem('usage', message)]);
}

export function internalError(error: unknown): ErrorItem {
  return errorItem('internal', firstLine(error) || 'an unknown failure');
}

export class FileTooLarge extends Error {
  constructor(
    readonly path: string,
    readonly bytes: number,
    readonly lines: number | null = null,
  ) {
    super(lines === null ? `${path} holds ${count(bytes)} bytes, more than the ${mib(FILE_TEXT_BYTES)} a file read as text may hold` : `${path} holds ${count(lines)} lines, more than the ${count(FILE_LINES)} a file read as text may hold`);
  }
}

export class TextTooLarge extends Error {
  constructor(
    readonly path: string,
    readonly bytes: number,
  ) {
    super(`the text read in this run reaches ${count(bytes)} bytes at ${path}, more than the ${mib(RUN_TEXT_BYTES)} one run may read`);
  }
}

export function tooLargeError(error: FileTooLarge | TextTooLarge): ErrorItem {
  if (error instanceof FileTooLarge) {
    const what = error.lines === null ? `${count(error.bytes)} bytes, more than the ${mib(FILE_TEXT_BYTES)}` : `${count(error.lines)} lines, more than the ${count(FILE_LINES)}`;
    return errorItem('file-too-large', `the file holds ${what} a file read as text may hold`, { file: error.path });
  }
  const message = `the text of the files read in this run reaches ${count(error.bytes)} bytes with this file, more than the ${mib(RUN_TEXT_BYTES)} one run may read`;
  return errorItem('text-too-large', message, { file: error.path });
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
  if (error instanceof FileTooLarge || error instanceof TextTooLarge) return tooLargeError(error);
  return fileUnreadable(path, codeOf(error) ?? 'an error');
}

export function readFailure(error: unknown): string {
  if (error instanceof FileTooLarge) return `it holds more than ${mib(FILE_TEXT_BYTES)}`;
  if (error instanceof NotRegular) return 'it is no regular file';
  return codeOf(error) ?? 'an error';
}
