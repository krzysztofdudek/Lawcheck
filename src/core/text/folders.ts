import { posix } from 'node:path';

// A folder below the top written as the top reaches it: '' for the top itself.
export function folderBelow(start: string, target: string): string {
  const joined = posix.normalize(posix.join(start === '' ? '.' : start, target === '' ? '.' : target)).replace(/\/$/, '');
  return joined === '.' ? '' : joined;
}
