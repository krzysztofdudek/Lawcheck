import type { ErrorItem } from '../../core/report/shapes.js';
import { firstLine } from '../../core/text/lines.js';

// A file the disk does not give, thrown through Runes, which asks for the bytes of files on its own.
export class Unreadable extends Error {
  readonly item: ErrorItem;

  constructor(
    readonly path: string,
    cause: string | ErrorItem,
  ) {
    const item: ErrorItem =
      typeof cause === 'string' ? { code: 'file-unreadable', file: path, line: null, message: `the file cannot be read (${cause})` } : cause;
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
  return new ReadStopped({
    code: 'parser-failed',
    file: path,
    line: null,
    message: `the ${language} reader fails on this file: ${firstLine(error)}`,
    next: `report the failure of the ${language} reader on ${path}; until it is fixed, no ${language} use can be judged`,
  });
}
