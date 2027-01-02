import { accessSync, constants, lstatSync, realpathSync, statSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { dirname, join } from 'node:path';
import { onDisk } from '../../core/text/names.js';
import type { Barrier, Kind, Standing } from '../../core/doors/disk.js';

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
    // lstat throws for a missing path and for one it may not look at, and the caller takes both as nothing there.
    return false;
  }
}

// On Windows, where no file has an executable bit, any file that is there answers yes, which is how Git for Windows takes a hook.
export function isRunnable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    // access throws for a missing file and for one git may not start, and git runs neither.
    return false;
  }
}

// Windows answers ENOENT for a path through a file where the others answer ENOTDIR, so the code does not say whether the folder can be made.
// The nearest thing that stands on the path does.
function barrierAbove(path: string): Barrier | null {
  for (let at = path; dirname(at) !== at; at = dirname(at)) {
    const standing = standingAt(at);
    if (standing === null) continue;
    if (standing.leadsTo === 'folder') return null;
    return standing.link && standing.leadsTo === null ? 'dangling' : 'no-folder';
  }
  return null;
}

export function barrierTo(folder: string): Barrier | null {
  try {
    if (!statSync(folder).isDirectory()) return 'no-folder';
    accessSync(folder, constants.X_OK);
    return null;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'EACCES' || code === 'EPERM') return 'denied';
    if (code === 'ELOOP') return 'dangling';
    if (code === 'ENOENT' || code === 'ENOTDIR') return barrierAbove(folder);
    throw error;
  }
}

export function isFolder(path: string | Buffer): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    // stat throws for a missing path and for one this user may not look at, and the caller walks neither.
    return false;
  }
}

export function isLink(root: string, path: string): boolean {
  try {
    return lstatSync(onDisk(root, path)).isSymbolicLink();
  } catch {
    // A path lstat cannot reach is no link that could lead out of the tree.
    return false;
  }
}

function kindOfStats(stat: Stats): Kind {
  if (stat.isSymbolicLink()) return 'link';
  if (stat.isDirectory()) return 'folder';
  return stat.isFile() ? 'file' : 'other';
}

export function kindAt(root: string, path: string): Kind | null {
  try {
    return kindOfStats(lstatSync(onDisk(root, path)));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

export function standingAt(path: string): Standing | null {
  let link: boolean;
  try {
    link = lstatSync(path).isSymbolicLink();
  } catch {
    // lstat throws for a missing path and for one this user may not look at, and of neither can anything be said.
    return null;
  }
  try {
    return { link, leadsTo: kindOfStats(statSync(path)) };
  } catch {
    // A link whose target is gone or out of reach leads to nothing.
    return { link, leadsTo: null };
  }
}

// Two names of one file have one identity, as on a file system that ignores case.
export function identityOf(root: string, path: string): string | null {
  try {
    const { dev, ino } = lstatSync(onDisk(root, path), { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    // A path that cannot be read has no identity, so no other name is the same file.
    return null;
  }
}

export function isReadThroughLink(root: string, file: string): boolean {
  try {
    return realpathSync(join(root, file)) !== join(root, file);
  } catch {
    // A path that does not resolve leads through no link; the read that follows names why it fails.
    return false;
  }
}
