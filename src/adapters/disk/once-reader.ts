import type { Read } from '../../core/law/typing.js';
import { TextTooLarge } from '../../core/report/errors.js';
import { RUN_TEXT_BYTES } from '../../core/report/limits.js';
import { onDisk } from '../../core/text/names.js';
import { readBounded } from './read-file.js';

const BINARY = Uint8Array.of(0);

// A text file is read again each time it is asked for, and counted once, so a run never holds its bytes beside its text.
export function onceReader(root: string): Read {
  const known = new Map<string, typeof BINARY | Error | number>();
  let total = 0;
  return (path) => {
    const entry = known.get(path);
    if (entry instanceof Error) throw entry;
    if (entry === BINARY) return BINARY;
    try {
      const read = readBounded(onDisk(root, path), path);
      if (read.binary) {
        known.set(path, BINARY);
        return BINARY;
      }
      if (entry === undefined) {
        total += read.bytes.length;
        if (total > RUN_TEXT_BYTES) throw new TextTooLarge(path, total);
        known.set(path, read.bytes.length);
      }
      return read.bytes;
    } catch (error) {
      known.set(path, error as Error);
      throw error;
    }
  };
}
