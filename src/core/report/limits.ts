import { MiB } from '../text/numbers.js';

// Most of these are the numbers of the table of limits in docs/config.md; MEMORY_CHECK_MS is on no page.
// The longest string Node can hold.
export const FILE_TEXT_BYTES = 536_870_888;
// The law, the settings and the verdicts file.
export const OWN_FILE_BYTES = 16 * MiB;
// How much code a run judges at a time, as decision 245 measured it. A file past it is judged alone and parsed by a thread of its own, which ends with it.
export const PORTION_BYTES = 8 * MiB;
// The text of the base is read beside a run that has its answer already, so a larger one is left out and never ends the run.
export const OLD_TEXT_BYTES = 16 * MiB;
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
// The least the setting memory takes, in MiB: a run holds about 100 before it reads a file, and one portion of dense code takes a few hundred.
export const LEAST_MEMORY = 512;
const MACHINE_SHARE = 0.85;
// What a run leaves of a small machine or container, for the first process of Lawcheck and a runner beside it.
export const MEMORY_BESIDE_BYTES = 256 * MiB;
export const MEMORY_RESERVE_BYTES = 128 * MiB;
export const MEMORY_CHECK_MS = 5;

// What one busy runner of script rules holds, and one thread that parses, as measured on a repository of 4,133 files: the count of each is cut to fit a share of the spare memory.
export const RUNNER_BYTES = 160 * MiB;
// What a runner holds, for each character of the file it judges, once a rule has walked its tree: measured on a file of statements of two characters, the most nodes a text was found to have.
export const RUNNER_BYTES_OF_CHAR = 512;
// What a runner holds at most for each node of a tree while it makes the objects a rule gets: 250 to 310 bytes in trees of one to three million nodes of TypeScript, Java and C#. It makes them at 7 MiB a millisecond, faster than the watch ends a run, so a tree that would not fit is not sent.
export const NODE_BYTES = 320;
// What the list of a file's lines takes for each line while it is made and sent to a runner. V8 copies the list as it grows, in one step that nothing can end, so a list that would not fit is not begun.
export const LINE_BYTES = 24;
// A file past it may take a runner more than half a gigabyte, so one runner at a time judges it.
export const HEAVY_BYTES = 1 * MiB;
export const PARSE_THREAD_BYTES = 96 * MiB;

// The most a run may hold on a machine with this much memory, whatever the settings ask for.
export function machineBound(total: number): number {
  const small = Math.max(total - MEMORY_BESIDE_BYTES, total / 2);
  return Math.floor((small <= MEMORY_BYTES ? small : Math.max(MEMORY_BYTES, total * MACHINE_SHARE)) / MiB) * MiB;
}

export function runBound(total: number, asked: number = MEMORY_BYTES): number {
  return Math.min(asked, machineBound(total));
}

// The most memory the syntax trees kept for the rules of one run may take: a third of what the run may hold. A tree past it is parsed again for each rule that asks.
export function treeMemoryBound(bound: number): number {
  return Math.floor(bound / 3);
}

export function isLarge(text: string): boolean {
  return text.length > PORTION_BYTES;
}

export interface MemoryRead {
  rss: number;
  // What the process has gained since the run turned to the file, and what the system has lost since then, which also counts the runner that judges it.
  stepGrowth: number | null;
  systemLoss?: number | null;
  available: number | null;
  total: number;
  // From the setting memory, in bytes, and left out where the default holds.
  asked?: number;
}

// A run that ends for memory names the file it was reading when that file took more than this share of the bound. A smaller one only came last, and leaving it out would not help.
const FILE_SHARE = 1 / 4;

export type MemoryCase = 'file' | 'run' | 'system-file' | 'system' | null;

export function tookMuch(grown: number | null, bound: number): boolean {
  return grown !== null && grown > bound * FILE_SHARE;
}

export function memoryCase(read: MemoryRead): MemoryCase {
  const bound = runBound(read.total, read.asked);
  const ofFile = (grown: number | null) => tookMuch(grown, bound);
  if (read.rss > bound) return ofFile(read.stepGrowth) ? 'file' : 'run';
  const lost = Math.max(read.stepGrowth ?? 0, read.systemLoss ?? 0);
  if (read.available !== null && read.available < MEMORY_RESERVE_BYTES) return ofFile(lost) ? 'system-file' : 'system';
  return null;
}
