import { closeSync, constants, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import type { BigIntStats } from 'node:fs';
import { codeOf, FileChanged, FileTooLarge, NotRegular } from '../../core/report/errors.js';
import { FILE_TEXT_BYTES, OWN_FILE_BYTES } from '../../core/report/limits.js';
import { HEAD_BYTES } from '../../core/text/lines.js';

// What the first look at a file finds. The mark holds its size and the times its content and its entry changed.
export interface Look {
  binary: boolean;
  size: number;
  mark: string;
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

function statsOf(fd: number): BigIntStats {
  return fstatSync(fd, { bigint: true });
}

function markOf({ size, mtimeNs, ctimeNs }: BigIntStats): string {
  return `${size} ${mtimeNs} ${ctimeNs}`;
}

function sizeOfFile(stat: BigIntStats, path: string): number {
  if (stat.isDirectory()) throw Object.assign(new Error('EISDIR: illegal operation on a directory, read'), { code: 'EISDIR' });
  if (!stat.isFile()) throw new NotRegular(path);
  return Number(stat.size);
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

function refuseLarge(path: string, size: number, limit: number): void {
  if (size > limit) throw new FileTooLarge(path, size, limit);
}

// A file may grow while it is read, so its size only says how much room to start with.
function wholeOf(fd: number, { path, size, limit }: { path: string; size: number; limit: number }): Buffer {
  refuseLarge(path, size, limit);
  let buffer = Buffer.allocUnsafe(Math.min(Math.max(size, HEAD_BYTES), limit) + 1);
  let got = 0;
  for (;;) {
    if (got === buffer.length) {
      const grown = Buffer.allocUnsafe(Math.min(buffer.length * 2, limit + 1));
      buffer.copy(grown, 0, 0, got);
      buffer = grown;
    }
    const n = readSync(fd, buffer, got, buffer.length - got, got);
    if (n === 0) return buffer.subarray(0, got);
    got += n;
    if (got > limit) throw new FileTooLarge(path, got, limit);
  }
}

// A binary file may hold gigabytes, so nothing past its head is read: git, too, tells a binary file by a NUL in its first 8,000 bytes.
export function lookAt(full: string | Buffer, path: string): Look {
  return whileOpen(full, (fd) => {
    const stat = statsOf(fd);
    const size = sizeOfFile(stat, path);
    const mark = markOf(stat);
    if (headOf(fd).includes(0)) return { binary: true, size, mark };
    refuseLarge(path, size, FILE_TEXT_BYTES);
    return { binary: false, size, mark };
  });
}

// The mark is read from the open file before and after its text, so the text is of the version the first look found.
export function readAsSeen(full: string | Buffer, path: string, { size, mark }: Look): Uint8Array {
  const refuseChanged = (fd: number) => {
    if (markOf(statsOf(fd)) !== mark) throw new FileChanged(path);
  };
  try {
    return whileOpen(full, (fd) => {
      refuseChanged(fd);
      const bytes = wholeOf(fd, { path, size, limit: FILE_TEXT_BYTES });
      refuseChanged(fd);
      return bytes;
    });
  } catch (error) {
    const code = codeOf(error);
    throw code === 'ENOENT' || code === 'ENOTDIR' ? new FileChanged(path) : error;
  }
}

// Only the first 8,000 bytes tell a binary file, so a file whose text no type needs is not read whole.
export function startsBinary(full: string | Buffer): boolean {
  return whileOpen(full, (fd) => headOf(fd).includes(0));
}

// Reads a file of Lawcheck's own.
export function readWhole(full: string | Buffer, path: string): Uint8Array {
  return whileOpen(full, (fd) => wholeOf(fd, { path, size: sizeOfFile(statsOf(fd), path), limit: OWN_FILE_BYTES }));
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
