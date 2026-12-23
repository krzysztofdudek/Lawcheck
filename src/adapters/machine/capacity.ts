import { readFileSync } from 'node:fs';
import { availableParallelism, freemem, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { HEAVY_BYTES, machineBound, MEMORY_BYTES, MEMORY_RESERVE_BYTES, runBound, RUNNER_BYTES, RUNNER_BYTES_OF_CHAR } from '../../core/report/limits.js';
import type { MemoryRoom } from '../../core/report/next-steps.js';

const CGROUPS = '/sys/fs/cgroup';

// The folder of the process's cgroup of the second version, as /proc names it from the root of the cgroups.
function ownCgroup(): string | null {
  return /^0::(\/.*)$/m.exec(readFileSync('/proc/self/cgroup', 'utf8'))?.[1] ?? null;
}

// The processors this run may use at once: what Node counts, or fewer where a cgroup gives the process a smaller share of processor time, as a container started with a limit of processors does. Node's own count leaves that share out.
export function cores(counted: number = availableParallelism(), share: string | null = cpuShare()): number {
  const [quota, period] = (share ?? '').trim().split(/\s+/).map(Number);
  if (quota === undefined || period === undefined || !(quota > 0) || !(period > 0)) return Math.max(1, counted);
  return Math.max(1, Math.min(counted, Math.ceil(quota / period)));
}

function cpuShare(): string | null {
  if (process.platform !== 'linux') return null;
  try {
    const own = ownCgroup();
    if (own !== null) return readFileSync(join(CGROUPS, own, 'cpu.max'), 'utf8');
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

interface Limited {
  folder: string;
  limit: number;
}

// The cgroups above the process's own that limit memory, such as the slice of a service, whose limit holds for all below it. Node reads the limit of the process's own cgroup alone.
export function limitedAbove(own: string, read: (file: string) => string | null): Limited[] {
  const found: Limited[] = [];
  for (let below = own, folder = dirname(own); folder !== below; below = folder, folder = dirname(folder)) {
    const limit = Number(read(join(folder, 'memory.max')));
    if (limit > 0) found.push({ folder, limit });
  }
  return found;
}

function cgroupFile(file: string): string | null {
  try {
    return readFileSync(join(CGROUPS, file), 'utf8');
  } catch {
    // The root of the cgroups has no limit and so no such file.
    return null;
  }
}

export function limitsAbove(): Limited[] {
  if (process.platform !== 'linux') return [];
  try {
    return limitedAbove(ownCgroup() ?? '/', cgroupFile);
  } catch {
    // Without /proc nothing names the cgroup, so no limit is known.
    return [];
  }
}

function leftAbove(above: Limited[]): number {
  let left = Infinity;
  for (const { folder, limit } of above) {
    const used = Number(cgroupFile(join(folder, 'memory.current')));
    left = Math.min(left, withCache(limit - used, cgroupFile(join(folder, 'memory.stat')), Infinity));
  }
  return left;
}

// The memory this process may use: the machine's, or the least limit of its cgroup and those above it where that is less, as in a container started with a limit of memory. Node's count of the machine's memory leaves that limit out.
export function memoryTotal(machine: number = totalmem(), limit: number = process.constrainedMemory(), above = limitsAbove()): number {
  return Math.min(machine, limit > 0 ? limit : Infinity, ...above.map((parent) => parent.limit));
}

// The setting memory, here in bytes, is cut to what the machine allows, so one number serves machines of every size.
export function memoryRoom(asked: number = MEMORY_BYTES, total: number = memoryTotal()): MemoryRoom {
  return { bound: runBound(total, asked), allowed: machineBound(total) };
}

export function spare(available: number | null = availableToSize()): number {
  return available === null ? Infinity : Math.max(0, available - 2 * MEMORY_RESERVE_BYTES);
}

// How many runners may judge at once, when the longest of their files has this many characters.
export function runnerLimit(processors: number = cores(), room: number = spare(), longest = 0): number {
  if (longest > HEAVY_BYTES) return 1;
  return Math.max(1, Math.min(processors, Math.floor(room / 2 / (RUNNER_BYTES + longest * RUNNER_BYTES_OF_CHAR))));
}

// The memory the system can still give: on Linux the kernel's estimate, or a container's limit less what its processes use; on Windows the physical memory that is free or on standby. macOS counts only the pages free this moment, which it keeps few, so there it gives no number.
export function availableNow(platform: NodeJS.Platform = process.platform, above = limitsAbove()): number | null {
  if (platform === 'darwin') return null;
  const left = process.availableMemory();
  if (platform !== 'linux') return left;
  const own = left >= MEMORY_RESERVE_BYTES ? left : withCache(left, cgroupStat(), freemem());
  return Math.min(own, leftAbove(above));
}

// What a run sizes its runners, threads and kept trees by, once at its start: availableNow with a cgroup's page cache and reclaimable slab always counted as left. Right after a checkout or an install they fill most of a container's limit, and availableNow, which the guard reads every few milliseconds, counts them only near the reserve.
export function availableToSize(
  platform: NodeJS.Platform = process.platform,
  left: number = process.availableMemory(),
  stat: string | null = platform === 'linux' ? cgroupStat() : null,
  free: number = freemem(),
): number | null {
  if (platform === 'darwin') return null;
  return platform === 'linux' ? Math.min(withCache(left, stat, free), leftAbove(limitsAbove())) : left;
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
    const own = ownCgroup();
    return own === null ? null : readFileSync(join(CGROUPS, own, 'memory.stat'), 'utf8');
  } catch {
    // Outside a cgroup of the second version the memory of the machine counts.
    return null;
  }
}
