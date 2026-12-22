import type { Read } from '../../core/law/typing.js';
import { onDisk } from '../../core/text/names.js';
import { lookAt, readAsSeen } from './read-file.js';
import type { Look } from './read-file.js';

const BINARY = Uint8Array.of(0);

// A run keeps what its first look at a file found and no text: a text file is read again each time it is asked for.
export function onceReader(root: string): Read {
  const looks = new Map<string, Look | Error>();
  const firstLook = (path: string): Look => {
    const seen = looks.get(path);
    if (seen instanceof Error) throw seen;
    if (seen !== undefined) return seen;
    try {
      const look = lookAt(onDisk(root, path), path);
      looks.set(path, look);
      return look;
    } catch (error) {
      looks.set(path, error as Error);
      throw error;
    }
  };
  const read = (path: string) => {
    const look = firstLook(path);
    return look.binary ? BINARY : readAsSeen(onDisk(root, path), path, look);
  };
  return Object.assign(read, { startsBinary: (path: string) => firstLook(path).binary, sizeOf: (path: string) => firstLook(path).size });
}
