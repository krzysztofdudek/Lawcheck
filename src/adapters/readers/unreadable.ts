import { errorItem, fileUnreadable } from '../../core/report/errors.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { firstLine } from '../../core/text/lines.js';

export const ISSUES = 'https://github.com/krzysztofdudek/Lawcheck/issues';

// A file the disk does not give, thrown through Runes, which asks for the bytes of files on its own.
export class Unreadable extends Error {
  readonly item: ErrorItem;

  constructor(
    readonly path: string,
    cause: string | ErrorItem,
  ) {
    const item = typeof cause === 'string' ? fileUnreadable(path, cause) : cause;
    super(`${path}: ${item.message}`);
    this.item = item;
  }
}

export class ReadStopped extends Error {
  constructor(readonly item: ErrorItem) {
    super(item.message);
  }
}

export function readerFailure(language: string, path: string, error: unknown): ReadStopped {
  if (error instanceof Unreadable) return new ReadStopped(error.item);
  const next = `report it at ${ISSUES} with the file, or ask the user to leave ${path} out of the types whose may_use is in force`;
  return new ReadStopped(errorItem('parser-failed', `the ${language} reader fails on this file: ${firstLine(error)}`, { file: path, next }));
}
