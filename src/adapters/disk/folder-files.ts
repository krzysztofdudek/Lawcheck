import { lstatSync, readdirSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { join } from 'node:path';
import type { FolderFile } from '../../core/doors/disk.js';
import { readWhole } from './read-file.js';

const UNSEEN = new Set(['.git', '.DS_Store']);

function fileAt(full: string, path: string): FolderFile {
  try {
    return { path, bytes: Buffer.from(readWhole(full, path)) };
  } catch (error) {
    return { path, bytes: null, error };
  }
}

// What a folder holds below a path of its own, as the law in force reads it: no .git, no .DS_Store, no special file, and nothing beyond a symbolic link, which is named with no bytes.
export function folderFiles(folder: string, path: string): FolderFile[] {
  const full = join(folder, path);
  let stat: Stats | undefined;
  try {
    stat = lstatSync(full, { throwIfNoEntry: false });
  } catch (error) {
    return [{ path, bytes: null, error }];
  }
  if (stat === undefined) return [];
  if (stat.isSymbolicLink()) return [{ path, bytes: null }];
  if (stat.isFile()) return [fileAt(full, path)];
  if (!stat.isDirectory()) return [];
  let names: string[];
  try {
    names = readdirSync(full);
  } catch (error) {
    return [{ path, bytes: null, error }];
  }
  return names.filter((name) => !UNSEEN.has(name)).sort().flatMap((name) => folderFiles(folder, `${path}/${name}`));
}
