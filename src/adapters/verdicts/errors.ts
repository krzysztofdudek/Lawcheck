import { readFailure } from '../../core/report/errors.js';
import { Unwritable } from '../../core/doors/disk.js';

export function writing<T>(path: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof Unwritable) throw error;
    throw new Unwritable(path, readFailure(error));
  }
}
