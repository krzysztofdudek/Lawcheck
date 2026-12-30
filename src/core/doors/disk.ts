import type { Read } from '../law/typing.js';
import { CONFIG } from '../report/paths.js';
import type { Variables } from '../settings/layers.js';
import type { Settings } from '../settings/settings.js';

export class Unwritable extends Error {
  constructor(
    readonly path: string,
    readonly cause: string,
    readonly next: string | null = null,
  ) {
    super(`${path} cannot be written (${cause})`);
  }
}

export class ConfigTooLarge extends Error {
  constructor(
    readonly bytes: number,
    readonly file: string = CONFIG,
  ) {
    super(`${file} holds ${bytes} bytes`);
  }
}

export type Kind = 'file' | 'folder' | 'link' | 'other';

export interface Standing {
  link: boolean;
  leadsTo: Kind | null;
}

// Why git can start no file of a folder that a setting names. A folder that is only missing has no barrier, since it can be made.
export type Barrier = 'no-folder' | 'dangling' | 'denied';

export interface FolderCopy {
  folder: string;
  release(): void;
}

// A file of a folder given by the user: bytes are null for a symbolic link, and for a file that error says could not be read.
export interface FolderFile {
  path: string;
  bytes: Buffer | null;
  error?: unknown;
}

export interface DiskDoor {
  folderFiles(folder: string, path: string): FolderFile[];
  realPath(path: string): string;
  mayBeThere(path: string): boolean;
  isThere(path: string): boolean;
  isSeen(path: string): boolean;
  isFolder(path: string | Buffer): boolean;
  isLink(root: string, path: string): boolean;
  kindAt(root: string, path: string): Kind | null;
  standingAt(path: string): Standing | null;
  identityOf(root: string, path: string): string | null;
  isReadThroughLink(root: string, file: string): boolean;
  startsBinary(full: string | Buffer): boolean;
  readWhole(full: string | Buffer, path: string): Uint8Array;
  fileNow(full: string): Buffer | null;
  onceReader(root: string): Read;
  readSettings(root: string, env: Variables, committed?: string | null): Settings;
  makeFolder(path: string): void;
  createFile(path: string, content: string, executable?: boolean): boolean;
  // Whether git would start the file as a hook.
  isRunnable(path: string): boolean;
  writeOver(path: string, content: string): string | null;
  barrierTo(folder: string): Barrier | null;
  writeCopy(root: string, files: [string, Uint8Array | string][]): FolderCopy;
}
