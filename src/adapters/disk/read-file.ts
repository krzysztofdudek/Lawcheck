import { closeSync, constants, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { FileTooLarge, NotRegular } from '../../core/report/errors.js';
import { FILE_LINES, FILE_TEXT_BYTES } from '../../core/report/limits.js';
import { HEAD_BYTES } from '../../core/text/lines.js';

export interface Bounded {
  bytes: Uint8Array;
  binary: boolean;
}

// A named pipe or a device opened for reading waits for a writer, and the thread waiting in that call cannot be ended; opened without waiting, it is refused by its kind.
const OPEN = process.platform === 'win32' ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK;

function whileOpen<T>(full: string | Buffer, read: (fd: number) => T): T {
  const fd = openSync(full, OPEN);
  try {
    return read(fd);
  } finally {
    closeSync(fd);
  }
}

function sizeOfFile(fd: number, path: string): number {
  const stat = fstatSync(fd);
  if (stat.isDirectory()) throw Object.assign(new Error('EISDIR: illegal operation on a directory, read'), { code: 'EISDIR' });
  if (!stat.isFile()) throw new NotRegular(path);
  return stat.size;
}

function headOf(fd: number): Buffer {
  const head = Buffer.allocUnsafe(HEAD_BYTES);
  let got = 0;
  while (got < HEAD_BYTES) {
    const n = readSync(fd, head, got, HEAD_BYTES - got, null);
    if (n === 0) break;
    got += n;
  }
  return head.subarray(0, got);
}

// A file may grow while it is read, so its size only says how much room to start with.
function readOn(fd: number, path: string, head: Buffer, size: number): Buffer {
  const limit = FILE_TEXT_BYTES;
  if (size > limit) throw new FileTooLarge(path, size);
  let buffer = Buffer.allocUnsafe(Math.min(Math.max(size, HEAD_BYTES), limit) + 1);
  let got = head.copy(buffer);
  for (;;) {
    if (got === buffer.length) {
      const grown = Buffer.allocUnsafe(Math.min(buffer.length * 2, limit + 1));
      buffer.copy(grown, 0, 0, got);
      buffer = grown;
    }
    const n = readSync(fd, buffer, got, buffer.length - got, null);
    if (n === 0) return buffer.subarray(0, got);
    got += n;
    if (got > limit) throw new FileTooLarge(path, got);
  }
}

// A binary file may hold gigabytes, so nothing past its head is read: git, too, tells a binary file by a NUL in its first 8,000 bytes.
export function readBounded(full: string | Buffer, path: string, headOnly = true): Bounded {
  return whileOpen(full, (fd) => {
    const size = sizeOfFile(fd, path);
    const head = headOf(fd);
    const nul = head.indexOf(0);
    // What is kept of the head is copied, since a part of it would hold all of its 8,000 bytes in memory.
    if (headOnly && nul >= 0) return { bytes: Buffer.from(head.subarray(0, nul + 1)), binary: true };
    if (head.length < HEAD_BYTES) return { bytes: Buffer.from(head), binary: false };
    const bytes = readOn(fd, path, head, size);
    // A run holds a line in memory at a cost of its own, so a file of short lines is bounded by their count as well as by its bytes.
    if (headOnly) refuseManyLines(bytes, path);
    return { bytes, binary: false };
  });
}

function refuseManyLines(bytes: Uint8Array, path: string): void {
  const got = bytes.length;
  const lines = lineEnds(bytes);
  if (lines > FILE_LINES) throw new FileTooLarge(path, got, lines);
}

// Only the first 8,000 bytes tell a binary file, so a file whose text no type needs is not read whole.
export function startsBinary(full: string | Buffer): boolean {
  return whileOpen(full, (fd) => headOf(fd).includes(0));
}

function lineEnds(bytes: Uint8Array): number {
  let lines = 0;
  for (let at = bytes.indexOf(10); at >= 0; at = bytes.indexOf(10, at + 1)) lines++;
  return bytes.length > 0 && bytes[bytes.length - 1] !== 10 ? lines + 1 : lines;
}

export function readWhole(full: string | Buffer, path: string): Uint8Array {
  return readBounded(full, path, false).bytes;
}

// For a comparison with the same file in a commit, which git gives whole, so no limit of a text file stands here.
export function fileNow(full: string): Buffer | null {
  try {
    return readFileSync(full);
  } catch {
    // A file that is gone or unreadable now cannot equal its commit, and the caller reads null as that.
    return null;
  }
}
