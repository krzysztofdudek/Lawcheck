import { copyFileSync, existsSync, statSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Env } from '../processes/find-program.js';
import { outputText } from './git.js';
import type { Git } from './git.js';

const DAY_S = 86_400;

// git diff writes the index again when the times of its files no longer match it, whatever GIT_OPTIONAL_LOCKS says, so the change is read through a copy of the index. A copy that keeps the index's modification time, cut to the whole second, lets git read a file changed in the second the index was written by its content; on a copy with a fresh time git trusts a same-size edit of that second as unchanged.
export function onIndexCopy<T>(git: Git, root: string, keepTime: boolean, read: (env: Env) => T): T {
  const printed = git.output(root, ['rev-parse', '--git-path', 'index']);
  const index = resolve(root, outputText(printed).replace(/\r?\n$/, ''));
  if (!existsSync(index)) return read({});
  let folder: string;
  try {
    folder = git.lifetime.guardedFolder('lawcheck-index-');
  } catch {
    // Without a temporary folder the diff reads the index itself: the change is the same, and git may write the index again with fresh times.
    return read({});
  }
  try {
    const copy = copyOfIndex(index, folder, keepTime);
    return read(copy === null ? {} : { GIT_INDEX_FILE: copy });
  } finally {
    git.lifetime.releaseFolder(folder);
  }
}

function copyOfIndex(index: string, folder: string, keepTime: boolean): string | null {
  const copy = join(folder, 'index');
  try {
    const { atimeMs, mtimeMs } = statSync(index);
    copyFileSync(index, copy);
    const time = keepTime ? Math.floor(mtimeMs / 1000) : Math.floor(Math.max(Date.now(), mtimeMs) / 1000) + DAY_S;
    utimesSync(copy, atimeMs / 1000, time);
    return copy;
  } catch {
    // Without the copy the diff reads the index itself, which gives the same change.
    return null;
  }
}
