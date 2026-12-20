import { firstLine } from '../text/lines.js';
import { count, mib } from '../text/numbers.js';
import { FILE_LINES, FILE_TEXT_BYTES, RUN_TEXT_BYTES } from './limits.js';
import type { ErrorItem } from './shapes.js';

export class Internal extends Error {}

export class Stop extends Error {
  constructor(readonly errors: ErrorItem[], readonly calls = 0) {
    super(errors[0]?.message ?? 'stopped');
  }
}

export function usage(message: string): Stop {
  return new Stop([{ code: 'usage', file: null, line: null, message }]);
}

export function internalError(error: unknown): ErrorItem {
  return { code: 'internal', file: null, line: null, message: firstLine(error) || 'an unknown failure' };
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
    return { code: 'file-too-large', file: error.path, line: null, message: `the file holds ${what} a file read as text may hold` };
  }
  return {
    code: 'text-too-large',
    file: error.path,
    line: null,
    message: `the text of the files read in this run reaches ${count(error.bytes)} bytes with this file, more than the ${mib(RUN_TEXT_BYTES)} one run may read`,
  };
}

export class NotRegular extends Error {
  constructor(readonly path: string) {
    super(`${path} is no regular file`);
  }
}

export function readError(path: string, error: unknown): ErrorItem {
  if (error instanceof NotRegular) return { code: 'file-unreadable', file: path, line: null, message: 'the file cannot be read (it is no regular file)' };
  if (error instanceof FileTooLarge || error instanceof TextTooLarge) return tooLargeError(error);
  const code = (error as NodeJS.ErrnoException).code ?? 'an error';
  return { code: 'file-unreadable', file: path, line: null, message: `the file cannot be read (${code})` };
}

export function readFailure(error: unknown): string {
  if (error instanceof FileTooLarge) return `it holds more than ${mib(FILE_TEXT_BYTES)}`;
  if (error instanceof NotRegular) return 'it is no regular file';
  return (error as NodeJS.ErrnoException).code ?? 'an error';
}
