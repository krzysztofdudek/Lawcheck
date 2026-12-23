import type { MemoryRoom } from '../../core/report/next-steps.js';
import { MiB } from '../../core/text/numbers.js';
import { beatOf, memoryOf, newProgress, poolOf, POOL_ASKED, POOL_HELD, POOL_NONE, writeStep } from '../../protocol/progress-layout.js';
import { memoryRoom } from './capacity.js';

// The main thread starts the watch when it starts the worker, which on a starved processor may take seconds to run its first line.
export function progressBuffer(): SharedArrayBuffer {
  const made = newProgress();
  beatOf(made)[0] = Date.now();
  writeStep(made, 'starting the command', '');
  return made;
}

export function askPoolToEnd(shared: SharedArrayBuffer): 'asked' | 'ending' | 'none' {
  const cell = poolOf(shared);
  const was = Atomics.compareExchange(cell, 0, POOL_HELD, POOL_ASKED);
  if (was === POOL_HELD) {
    Atomics.notify(cell, 0);
    return 'asked';
  }
  return was === POOL_ASKED ? 'ending' : 'none';
}

type Release = () => Promise<void>;

// The command marks each step that may take long without yielding, and the file it is about, so the thread that watches it can name the step that never ended or that took too much memory.
export class StepRecord {
  private shared: SharedArrayBuffer | null = null;
  private beat: Float64Array | null = null;
  private pool: Int32Array | null = null;
  private asked: number | undefined;
  // The run says in the pool's cell whether it holds memory it can give back: the trees the reader keeps for the rules of the run and the threads that parse (src/adapters/readers/), and the runners of script rules past the first (src/adapters/rule-host/). The thread that watches reads the memory of the whole process and cannot tell which of several files parsed at once grows it, so while the run holds such memory it asks for it and ends the run only after the run has given it back, or has not in time.
  private watching = false;
  private readonly releases = new Set<Release>();

  attach(shared: SharedArrayBuffer): void {
    this.shared = shared;
    this.beat = beatOf(shared);
    this.beat[0] = Date.now();
    this.pool = poolOf(shared);
    this.watching = false;
    this.releases.clear();
  }

  step(what: string, file = ''): void {
    if (this.beat === null) return;
    this.beat[0] = Date.now();
    writeStep(this.shared!, what, file);
  }

  // The settings of the run say how much memory it may hold, and the thread that watches reads it from there.
  mayHold(mebibytes: number | null): void {
    this.asked = mebibytes === null ? undefined : mebibytes * MiB;
    if (this.shared !== null) memoryOf(this.shared)[0] = this.asked ?? 0;
  }

  memory(): MemoryRoom {
    return memoryRoom(this.asked);
  }

  alive(): void {
    if (this.beat !== null) this.beat[0] = Date.now();
  }

  holding(release: Release): () => void {
    const cell = this.pool;
    if (cell === null) return () => undefined;
    const drop = () => {
      if (!this.releases.delete(release) || this.releases.size > 0) return;
      if (Atomics.compareExchange(cell, 0, POOL_HELD, POOL_NONE) === POOL_HELD) Atomics.notify(cell, 0);
    };
    this.releases.add(release);
    if (Atomics.compareExchange(cell, 0, POOL_NONE, POOL_HELD) === POOL_ASKED) {
      this.giveBack(cell);
      return drop;
    }
    if (this.watching) return drop;
    this.watching = true;
    this.watch(cell);
    return drop;
  }

  private watch(cell: Int32Array): void {
    const waited = Atomics.waitAsync(cell, 0, POOL_HELD);
    const then = () => {
      if (cell !== this.pool) return;
      const now = Atomics.load(cell, 0);
      if (now === POOL_HELD) return this.watch(cell);
      this.watching = false;
      if (now === POOL_ASKED) this.giveBack(cell);
    };
    if (waited.async) void waited.value.then(then);
    else then();
  }

  private giveBack(cell: Int32Array): void {
    const all = [...this.releases];
    this.releases.clear();
    // A release that fails has still left the pool, so the cell is cleared all the same.
    void Promise.all(all.map((release) => release().catch(() => undefined))).then(() => Atomics.store(cell, 0, POOL_NONE));
  }
}
