import { existsSync, watch } from 'node:fs';
import { join } from 'node:path';

export const REVIEW = ['check', '--review', '--base', 'main'];

export function stop(path: string, message: string, next: string): string {
  return ['lawcheck: ERROR  1 error', '', `${path}  error[file-unwritable]  ${message}`, '  why:  what Lawcheck cannot write is lost, so the run cannot say it is done', '', `next: ${next}`, ''].join('\n');
}

// The review makes `.lawcheck/.local/failures` after its check of the file's size and its probe of the folder, and just before it takes the lock; with the lock held by the test it waits there, so the folder's appearing is the event that shows the review is held.
export async function heldAtLock(local: string, review: Promise<unknown>): Promise<void> {
  const failures = join(local, 'failures');
  let stop = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    const watcher = watch(local, () => {
      if (existsSync(failures)) resolve();
    });
    stop = () => watcher.close();
    if (existsSync(failures)) resolve();
  });
  const ended = review.then(() => {
    throw new Error('the review ended before it was held at the lock');
  });
  try {
    await Promise.race([held, ended]);
  } finally {
    stop();
  }
}
