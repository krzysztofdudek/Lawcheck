import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { FileTooLarge, NotRegular } from './core/report/errors.js';
import { FILE_LINES, FILE_TEXT_BYTES } from './core/report/limits.js';
import { HEAD_BYTES } from './core/text/lines.js';

export interface Bounded {
  bytes: Uint8Array;
  binary: boolean;
}

const head = Buffer.allocUnsafe(HEAD_BYTES);

// A named pipe or a device opened for reading waits for a writer, and the thread waiting in that call cannot be ended; opened without waiting, it is refused by its kind.
const OPEN = process.platform === 'win32' ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK;

// A binary file is known by its first 8,000 bytes, so only they are read, and only up to the NUL is kept; a text file is read whole, up to its limit.
export function readBounded(full: string | Buffer, path: string, headOnly = true): Bounded {
  const limit = FILE_TEXT_BYTES;
  const fd = openSync(full, OPEN);
  try {
    const stat = fstatSync(fd);
    if (stat.isDirectory()) throw Object.assign(new Error('EISDIR: illegal operation on a directory, read'), { code: 'EISDIR' });
    if (!stat.isFile()) throw new NotRegular(path);
    const size = stat.size;
    let got = 0;
    while (got < HEAD_BYTES) {
      const n = readSync(fd, head, got, HEAD_BYTES - got, null);
      if (n === 0) break;
      got += n;
    }
    const nul = head.subarray(0, got).indexOf(0);
    if (headOnly && nul >= 0) return { bytes: Buffer.from(head.subarray(0, nul + 1)), binary: true };
    if (got < HEAD_BYTES) return { bytes: Buffer.from(head.subarray(0, got)), binary: false };
    if (size > limit) throw new FileTooLarge(path, size);
    let buffer = Buffer.allocUnsafe(Math.min(Math.max(size, HEAD_BYTES), limit) + 1);
    head.copy(buffer, 0, 0, got);
    for (;;) {
      if (got === buffer.length) {
        if (got > limit) throw new FileTooLarge(path, got);
        const grown = Buffer.allocUnsafe(Math.min(buffer.length * 2, limit + 1));
        buffer.copy(grown, 0, 0, got);
        buffer = grown;
      }
      const n = readSync(fd, buffer, got, buffer.length - got, null);
      if (n === 0) break;
      got += n;
      if (got > limit) throw new FileTooLarge(path, got);
    }
    const bytes = buffer.subarray(0, got);
    // A run holds a line in memory at a cost of its own, so a file of short lines is bounded by their count as well as by its bytes.
    if (headOnly) {
      const lines = lineEnds(bytes);
      if (lines > FILE_LINES) throw new FileTooLarge(path, got, lines);
    }
    return { bytes, binary: false };
  } finally {
    closeSync(fd);
  }
}

// Only the first 8,000 bytes tell a binary file, so a file whose text no type needs is not read whole.
export function startsBinary(full: string | Buffer): boolean {
  const fd = openSync(full, OPEN);
  try {
    let got = 0;
    while (got < HEAD_BYTES) {
      const n = readSync(fd, head, got, HEAD_BYTES - got, null);
      if (n === 0) break;
      got += n;
    }
    return head.subarray(0, got).includes(0);
  } finally {
    closeSync(fd);
  }
}

function lineEnds(bytes: Uint8Array): number {
  let lines = 0;
  for (let at = bytes.indexOf(10); at >= 0; at = bytes.indexOf(10, at + 1)) lines++;
  return bytes.length > 0 && bytes[bytes.length - 1] !== 10 ? lines + 1 : lines;
}

export function readWhole(full: string | Buffer, path: string): Uint8Array {
  return readBounded(full, path, false).bytes;
}
