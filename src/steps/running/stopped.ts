import { Unwritable } from '../../adapters/disk/unwritable.js';
import { GitFailed, NoGit } from '../../adapters/git/git.js';
import { FULL_NEXT, VerdictsUnreadable } from '../../adapters/verdicts/errors.js';
import { Internal, Stop } from '../../core/report/errors.js';
import { VERDICTS } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { damagedRepository } from '../opening/root.js';

function errorOf(error: unknown): ErrorItem | null {
  if (error instanceof Unwritable) {
    const next = error.next === null ? {} : { next: error.next };
    return { code: 'file-unwritable', file: error.path, line: null, message: `cannot be written (${error.cause})`, ...next };
  }
  if (error instanceof VerdictsUnreadable) {
    const next = error.cause.startsWith('it holds more') ? { next: FULL_NEXT } : {};
    return { code: 'file-unreadable', file: VERDICTS, line: null, message: `the file cannot be read (${error.cause})`, ...next };
  }
  if (error instanceof NoGit) return { code: 'no-git', file: null, line: null, message: error.message };
  if (!(error instanceof GitFailed)) return null;
  const damaged = damagedRepository(error);
  if (damaged === null) throw new Internal(error.message);
  return damaged;
}

export async function stopped<T>(body: () => Promise<T> | T): Promise<T | { errors: ErrorItem[]; calls?: number }> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof Stop) return error.calls === 0 ? { errors: error.errors } : { errors: error.errors, calls: error.calls };
    const item = errorOf(error);
    if (item === null) throw error;
    return { errors: [item] };
  }
}
