import { closeSync, constants, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { availableParallelism, freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { FileTooLarge, NotRegular } from './core/report/errors.js';
import { FILE_LINES, FILE_TEXT_BYTES, MEMORY_RESERVE_BYTES, RUNNER_BYTES } from './core/report/limits.js';
import { HEAD_BYTES } from './core/text/lines.js';

// The processors this run may use at once: what Node counts, or fewer where a cgroup gives the process a smaller share of processor time, as a container started with a limit of processors does. Node's own count leaves that share out.
export function cores(counted: number = availableParallelism(), share: string | null = cpuShare()): number {
  const [quota, period] = (share ?? '').trim().split(/\s+/).map(Number);
  if (quota === undefined || period === undefined || !(quota > 0) || !(period > 0)) return Math.max(1, counted);
  return Math.max(1, Math.min(counted, Math.ceil(quota / period)));
}

function cpuShare(): string | null {
  if (process.platform !== 'linux') return null;
  try {
    const own = /^0::(\/.*)$/m.exec(readFileSync('/proc/self/cgroup', 'utf8'));
    if (own !== null) return readFileSync(join('/sys/fs/cgroup', own[1]!, 'cpu.max'), 'utf8');
  } catch {
    // A cgroup of the first version, or none: its two files below.
  }
  try {
    return `${readFileSync('/sys/fs/cgroup/cpu/cpu.cfs_quota_us', 'utf8').trim()} ${readFileSync('/sys/fs/cgroup/cpu/cpu.cfs_period_us', 'utf8').trim()}`;
  } catch {
    return null;
  }
}

// The memory this process may use: the machine's, or the limit of its cgroup where that is less, as in a container started with a limit of memory. Node's count of the machine's memory leaves that limit out.
export function memoryTotal(machine: number = totalmem(), limit: number = process.constrainedMemory()): number {
  return limit > 0 && limit < machine ? limit : machine;
}

// The memory a run may spend on going faster: what the system can give now, less twice the reserve the memory guard keeps. Where the system gives no number, nothing holds the run back. A run in a small container so starts few runners, no parsing threads and keeps few trees, instead of filling its memory and giving them back.
export function spare(available: number | null = availableToSize()): number {
  return available === null ? Infinity : Math.max(0, available - 2 * MEMORY_RESERVE_BYTES);
}

// The runners a run may have at once: half of its spare memory in runners, never more than its processors and never fewer than one.
export function runnerLimit(processors: number = cores(), room: number = spare()): number {
  return Math.max(1, Math.min(processors, Math.floor(room / 2 / RUNNER_BYTES)));
}

// The memory the system can still give: on Linux the kernel's estimate, or a container's limit less what its processes use; on Windows the physical memory that is free or on standby. macOS counts only the pages free this moment, which it keeps few, so there it gives no number.
export function availableNow(platform: NodeJS.Platform = process.platform): number | null {
  if (platform === 'darwin') return null;
  const left = process.availableMemory();
  if (platform !== 'linux' || left >= MEMORY_RESERVE_BYTES) return left;
  return withCache(left, cgroupStat(), freemem());
}

// What a run sizes its runners, threads and kept trees by, once at its start: availableNow with a cgroup's page cache and reclaimable slab always counted as left. Right after a checkout or an install they fill most of a container's limit, and availableNow, which the guard reads every few milliseconds, counts them only near the reserve.
export function availableToSize(platform: NodeJS.Platform = process.platform, left: number = process.availableMemory(), stat: string | null = platform === 'linux' ? cgroupStat() : null, free: number = freemem()): number | null {
  if (platform === 'darwin') return null;
  return platform === 'linux' ? withCache(left, stat, free) : left;
}

// A cgroup v2 counts its page cache as used, so right after a large write its limit less its use reads near nothing; where the kernel charges its own memory to the cgroup (most kernels; not one booted with cgroup.memory=nokmem), the dentries and inodes of every file the cgroup touched count as used too. The kernel takes both back before it kills a process of the cgroup, so they count as left, as the kernel's own estimate of available memory counts the page cache and the reclaimable slab, and never as more than that estimate. Shared memory and tmpfs are not on these lists.
export function withCache(left: number, stat: string | null, free: number): number {
  if (stat === null) return left;
  let cache = 0;
  for (const line of stat.split('\n')) {
    const [key, value] = line.split(' ');
    if (key === 'active_file' || key === 'inactive_file' || key === 'slab_reclaimable') cache += Number(value) || 0;
  }
  return cache === 0 ? left : Math.min(free, left + cache);
}

function cgroupStat(): string | null {
  try {
    const own = /^0::(\/.*)$/m.exec(readFileSync('/proc/self/cgroup', 'utf8'));
    return own === null ? null : readFileSync(join('/sys/fs/cgroup', own[1]!, 'memory.stat'), 'utf8');
  } catch {
    return null;
  }
}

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
