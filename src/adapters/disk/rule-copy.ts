import { lstatSync, mkdirSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LOCAL } from '../../core/report/paths.js';
import { Unwritable } from '../../core/doors/disk.js';
import type { FolderCopy } from '../../core/doors/disk.js';

// Makes a folder that is gone once the tool is, even when the tool is killed.
export interface Folders {
  guardedFolder(prefix: string, parent?: string): string;
  releaseFolder(path: string): void;
}

function cannot(cause: string): Unwritable {
  return new Unwritable(LOCAL, cause);
}

function orCannot<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof Unwritable) throw error;
    throw cannot((error as NodeJS.ErrnoException).code ?? 'the system gave no error code');
  }
}

function madeHere(local: string): boolean {
  try {
    mkdirSync(local, { recursive: false });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

// The folders the run removes once empty: those it made. A repository with no law has no .lawcheck until a law from a folder is copied, and of the runs that share it the last one out removes it, whichever made it.
function makeLocal(root: string, local: string): string[] {
  const top = join(root, '.lawcheck');
  return orCannot(() => {
    const made = madeHere(top) ? [top] : [];
    if (!lstatSync(top).isDirectory()) throw new Unwritable('.lawcheck', 'it is no folder');
    if (madeHere(local)) made.unshift(local);
    if (!lstatSync(local).isDirectory()) throw cannot('it is no folder');
    return lstatSync(join(top, 'law.yaml'), { throwIfNoEntry: false }) === undefined ? [local, top] : made;
  });
}

function removeEmpty(folders: string[]): void {
  for (const folder of folders) {
    try {
      rmdirSync(folder);
    } catch {
      // Another run, or the reader cache, holds something there, and then the folder stays.
    }
  }
}

// A run beside this one removes the folders it made once they are empty, which may be between their making here and the copy's.
function placeForCopy(root: string, folders: Folders, local: string): { folder: string; made: string[] } {
  for (let tries = 1; ; tries++) {
    try {
      const made = makeLocal(root, local);
      return { folder: orCannot(() => folders.guardedFolder('law-from-', local)), made };
    } catch (error) {
      if (!(error instanceof Unwritable) || error.cause !== 'ENOENT' || tries === 100) throw error;
    }
  }
}

function writeInto(folder: string, files: [string, Uint8Array | string][]): void {
  for (const [path, bytes] of files) {
    const target = join(folder, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
}

export function writeCopy(root: string, folders: Folders, files: [string, Uint8Array | string][]): FolderCopy {
  const { folder, made } = placeForCopy(root, folders, join(root, LOCAL));
  const release = () => {
    folders.releaseFolder(folder);
    removeEmpty(made);
  };
  try {
    orCannot(() => writeInto(folder, files));
  } catch (error) {
    release();
    throw error;
  }
  return { folder, release };
}
