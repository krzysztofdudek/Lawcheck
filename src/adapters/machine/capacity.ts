import { readFileSync } from 'node:fs';
import { availableParallelism, freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { MEMORY_RESERVE_BYTES, RUNNER_BYTES } from '../../core/report/limits.js';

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
    const [quota, period] = ['quota', 'period'].map((name) => readFileSync(`/sys/fs/cgroup/cpu/cpu.cfs_${name}_us`, 'utf8').trim());
    return `${quota} ${period}`;
  } catch {
    // No cgroup of the first version either, so the processors of the machine count.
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
export function availableToSize(
  platform: NodeJS.Platform = process.platform,
  left: number = process.availableMemory(),
  stat: string | null = platform === 'linux' ? cgroupStat() : null,
  free: number = freemem(),
): number | null {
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
    // Outside a cgroup of the second version the memory of the machine counts.
    return null;
  }
}
