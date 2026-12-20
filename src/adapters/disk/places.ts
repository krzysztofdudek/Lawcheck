import { lstatSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { onDisk } from '../../core/text/names.js';

export function realPath(path: string): string {
  return realpathSync(path);
}

// A folder or a link to nothing at the path is there too, and so may be what lies in a folder that cannot be searched.
export function mayBeThere(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EACCES';
  }
}

// A link to nothing is there; a path whose folder cannot be searched fails.
export function isThere(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function isSeen(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

export function isFolder(path: string | Buffer): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function isLink(root: string, path: string): boolean {
  try {
    return lstatSync(onDisk(root, path)).isSymbolicLink();
  } catch {
    return false;
  }
}

export function isReadThroughLink(root: string, file: string): boolean {
  try {
    return realpathSync(join(root, file)) !== join(root, file);
  } catch {
    return false;
  }
}
