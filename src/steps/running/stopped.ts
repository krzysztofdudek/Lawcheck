import { Unwritable } from '../../core/doors/disk.js';
import { GitFailed, NoGit } from '../../core/doors/git.js';
import { FULL_NEXT, VerdictsUnreadable } from '../../core/doors/verdicts.js';
import { errorItem, fileUnreadable, fileUnwritable, Internal, Stop } from '../../core/report/errors.js';
import { VERDICTS } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { damagedRepository } from '../opening/root.js';

function errorOf(error: unknown): ErrorItem | null {
  if (error instanceof Unwritable) {
    return fileUnwritable(error.path, { cause: error.cause }, error.next);
  }
  if (error instanceof VerdictsUnreadable) {
    return fileUnreadable(VERDICTS, error.cause, { next: error.cause.startsWith('it holds more') ? FULL_NEXT : null });
  }
  if (error instanceof NoGit) return errorItem('no-git', error.message, { next: error.next });
  const damaged = damagedRepository(error);
  if (damaged === null && error instanceof GitFailed) throw new Internal(error.message);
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
