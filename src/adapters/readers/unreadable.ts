import { errorItem, fileUnreadable, parserFull, Stop } from '../../core/report/errors.js';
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

  // What a run says of a file that changed under it holds for neither version, so not even the read of one rule may go on.
  get endsRun(): boolean {
    return this.item.code === 'file-changed';
  }
}

export class ReadStopped extends Error {
  constructor(readonly item: ErrorItem) {
    super(item.message);
  }
}

export function readerFailure(language: string, path: string, error: unknown): ReadStopped {
  if (error instanceof Unreadable) return new ReadStopped(error.item);
  const next = `report it at ${ISSUES} with the file; leaving ${path} out of the types whose may_use is in force or whose rules read its tree or uses is the user's decision`;
  return new ReadStopped(errorItem('parser-failed', `the ${language} reader fails on this file: ${firstLine(error)}`, { file: path, next }));
}

// A rule may pass over a file whose parse failed, and a parser that ran out of memory says nothing about the file, so it ends the run.
export function requireParser<T extends { parserFull?: true }>(parsed: T, what: string, file: string): T {
  if (parsed.parserFull === true) throw new Stop([parserFull(what, file)]);
  return parsed;
}
