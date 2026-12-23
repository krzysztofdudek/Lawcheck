import { MiB } from '../../core/text/numbers.js';
import type { StepRecord } from '../machine/step-record.js';
import { collectGarbage } from './collect-garbage.js';
import { OwnThread } from './own-thread.js';
import { ParsePool } from './parse-pool.js';

// The most threads the pool has, on any machine: each holds a JavaScript realm and the grammars it loaded, which count toward the memory the run may hold.
const POOL_THREADS = 4;
// A rule that asks for trees starts no thread for fewer files than this.
export const POOL_FROM = 8;
// How much code must wait for its uses or its names before a run starts threads for it. They take about a quarter of a second to start, and below about half of this the command alone was as fast.
export const CODE_FROM = 1 * MiB;
// How many files are on their way to the threads at once.
export const AHEAD = 32;

interface ThreadsOf {
  grammarDir: string;
  record: StepRecord;
  // How many threads the machine has room for.
  room: number;
  // The heap a thread of the pool may have, in bytes.
  heap: number;
  // How much code starts the threads.
  from: number;
  // Called when the first thread starts, so the run knows it holds memory it can give back.
  onStart: () => void;
}

// The threads that parse for a run: a pool for ordinary files, and one of its own for a file too large for the pool.
export class ReaderThreads {
  readonly own: OwnThread;
  private current: ParsePool | null;
  private hasEnded = false;

  constructor(private readonly of: ThreadsOf) {
    const { grammarDir, record } = of;
    this.own = new OwnThread({ grammarDir, record, makeRoom: () => this.makeRoom() });
    this.current = this.newPool();
  }

  get from(): number {
    return this.of.from;
  }

  // The pool, unless this machine or this moment of the run has none.
  get pool(): ParsePool | null {
    return this.current?.ended === false ? this.current : null;
  }

  // For good: the run came near its memory, and from then on the command parses each file itself.
  async end(): Promise<void> {
    this.hasEnded = true;
    await this.current?.end();
  }

  // A large file takes much of what the run may hold, so what the portion before it left goes first. The files after it get threads again.
  private async makeRoom(): Promise<void> {
    await this.current?.end();
    if (!this.hasEnded) this.current = this.newPool();
    collectGarbage();
  }

  private newPool(): ParsePool | null {
    const { room, from: _, ...of } = this.of;
    // The command resolves uses while the threads parse, so it takes one of the processors. On 4 processors a check of every file held 90 to 150 MB less with 3 threads than with 4, and was as fast.
    return room > 1 ? new ParsePool({ ...of, size: Math.max(2, Math.min(room - 1, POOL_THREADS)) }) : null;
  }
}
