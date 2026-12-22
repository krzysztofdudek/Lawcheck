import { MiB } from '../text/numbers.js';

// Most of these are the numbers of the table of limits in docs/config.md; MEMORY_CHECK_MS is on no page.
// The longest string Node can hold.
export const FILE_TEXT_BYTES = 536_870_888;
// The law, the settings and the verdicts file.
export const OWN_FILE_BYTES = 16 * MiB;
// How much code a run judges at a time, as decision 245 measured it. A file past it is judged alone and parsed by a thread of its own, which ends with it.
export const PORTION_BYTES = 8 * MiB;
export const RUN_FINDINGS = 200_000;
export const RUN_MESSAGE_CHARS = 16 * MiB;
export const MESSAGE_CHARS = 4096;
export const RULES_RUN_MS = 600_000;
export const LAW_BYTES = 1 * MiB;
export const CONFIG_BYTES = 1 * MiB;
export const LAW_RULES = 10_000;
export const LAW_TYPES = 1_000;
export const STEP_MS = 30_000;
export const MEMORY_BYTES = 1536 * MiB;
export const MEMORY_SHARE = 0.85;
export const MEMORY_RESERVE_BYTES = 128 * MiB;
export const MEMORY_CHECK_MS = 5;

// What one busy runner of script rules holds, and one thread that parses, as measured on a repository of 4,133 files: the count of each is cut to fit a share of the spare memory.
export const RUNNER_BYTES = 160 * MiB;
export const PARSE_THREAD_BYTES = 96 * MiB;

export function runBound(total: number): number {
  return Math.min(MEMORY_BYTES, Math.floor((total * MEMORY_SHARE) / MiB) * MiB);
}

// The most memory the syntax trees kept for the rules of one run may take: a third of what the run may hold. A tree past it is parsed again for each rule that asks.
export function treeMemoryBound(total: number): number {
  return Math.floor(runBound(total) / 3);
}

export function isLarge(text: string): boolean {
  return text.length > PORTION_BYTES;
}

export interface MemoryRead {
  rss: number;
  stepGrowth: number | null;
  available: number | null;
  total: number;
}

// A run that ends for memory names the file it was reading when that file took more than this share of the bound. A smaller one only came last, and leaving it out would not help.
const FILE_SHARE = 1 / 4;

export type MemoryCase = 'file' | 'run' | 'system-file' | 'system' | null;

export function memoryCase(read: MemoryRead): MemoryCase {
  const bound = runBound(read.total);
  const ofFile = read.stepGrowth !== null && read.stepGrowth > bound * FILE_SHARE;
  if (read.rss > bound) return ofFile ? 'file' : 'run';
  if (read.available !== null && read.available < MEMORY_RESERVE_BYTES) return ofFile ? 'system-file' : 'system';
  return null;
}
