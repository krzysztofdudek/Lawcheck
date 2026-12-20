import { lstatSync, mkdirSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LOCAL } from '../../core/report/paths.js';
import { Unwritable } from './unwritable.js';

// Makes a folder that is gone once the tool is, even when the tool is killed.
export interface Folders {
  guardedFolder(prefix: string, parent?: string): string;
  releaseFolder(path: string): void;
}

export interface FolderCopy {
  folder: string;
  release(): void;
}

function cannot(cause: string): Unwritable {
  return new Unwritable(LOCAL, cause);
}

function orCannot<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof Unwritable) throw error;
    throw cannot((error as NodeJS.ErrnoException).code ?? 'an error');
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

// Whether the folder was made now, so that the run removes only a folder it made.
function makeLocal(root: string, local: string): boolean {
  const made = orCannot(() => {
    if (!lstatSync(join(root, '.lawcheck')).isDirectory()) throw cannot('.lawcheck is no folder');
    return madeHere(local);
  });
  if (!lstatSync(local).isDirectory()) throw cannot('it is no folder');
  return made;
}

function writeInto(folder: string, files: [string, Uint8Array | string][]): void {
  for (const [path, bytes] of files) {
    const target = join(folder, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
}

export function writeCopy(root: string, folders: Folders, files: [string, Uint8Array | string][]): FolderCopy {
  const local = join(root, LOCAL);
  const made = makeLocal(root, local);
  const folder = orCannot(() => folders.guardedFolder('law-from-', local));
  const release = () => {
    folders.releaseFolder(folder);
    if (!made) return;
    try {
      rmdirSync(local);
    } catch {
      // The reader cache may have written into the folder during the run, and then it stays.
    }
  };
  try {
    orCannot(() => writeInto(folder, files));
  } catch (error) {
    release();
    throw error;
  }
  return { folder, release };
}
