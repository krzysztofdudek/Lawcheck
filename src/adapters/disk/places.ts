import { lstatSync, realpathSync, statSync } from 'node:fs';
import type { Stats } from 'node:fs';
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

export type Kind = 'file' | 'folder' | 'link' | 'other';

function kindOfStats(stat: Stats): Kind {
  if (stat.isSymbolicLink()) return 'link';
  if (stat.isDirectory()) return 'folder';
  return stat.isFile() ? 'file' : 'other';
}

// What lies at the path itself, or null when nothing does.
export function kindAt(root: string, path: string): Kind | null {
  try {
    return kindOfStats(lstatSync(onDisk(root, path)));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

export interface Standing {
  link: boolean;
  // What is there once a link is followed, or null when the link leads nowhere.
  leadsTo: Kind | null;
}

export function standingAt(path: string): Standing | null {
  let link: boolean;
  try {
    link = lstatSync(path).isSymbolicLink();
  } catch {
    return null;
  }
  try {
    return { link, leadsTo: kindOfStats(statSync(path)) };
  } catch {
    return { link, leadsTo: null };
  }
}

// Two names of one file have one identity, as on a file system that ignores case.
export function identityOf(root: string, path: string): string | null {
  try {
    const { dev, ino } = lstatSync(onDisk(root, path), { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}

export function isReadThroughLink(root: string, file: string): boolean {
  try {
    return realpathSync(join(root, file)) !== join(root, file);
  } catch {
    return false;
  }
}
