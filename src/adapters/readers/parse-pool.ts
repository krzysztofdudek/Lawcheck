import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { MiB } from '../../core/text/numbers.js';
import { readParseAnswer } from '../../protocol/parse-thread.js';
import type { ParseAnswer, ParseJob, ParseStart } from '../../protocol/parse-thread.js';
import type { StepRecord } from '../machine/step-record.js';
import { PARSE_THREAD } from '../own-files/package.js';

// What a parse of the pool gives when its thread or the whole pool has ended: the caller then has the file parsed alone, in its turn and under the step that names the file.
export const ALONE = Symbol('alone');

// How long one file may take in the pool. A parse past it ends its thread, and the file is parsed again under its own step, where the limit of a step names it.
const PARSE_MS = 5_000;
// A pool that loses this many threads ends, so a machine where no thread can work does not start one for every file.
const MOST_LOST = 8;

// The readers make millions of short-lived objects. With this room for them a check of every file took about a sixth less processor time on guava and Newtonsoft.Json than with Node's own, and no more memory.
const YOUNG_MB = 64;

// The longest file a thread of the pool takes. V8 does not always end the thread alone when its objects outgrow its heap: 5 MiB of C# ended the whole process. So the heap leaves a wide margin over what the densest text of this length was found to need, and a longer file is parsed by the command or by a thread of its own.
export const POOL_CHARS = 192 * 1024;
export const POOL_HEAP_BYTES = 192 * MiB;

type Parsed = ParseAnswer | typeof ALONE;

interface Job extends ParseJob {
  settle: (answer: Parsed) => void;
  timer?: NodeJS.Timeout;
}

interface PoolOf {
  grammarDir: string;
  size: number;
  heap: number;
  record: StepRecord;
  onStart: () => void;
}

// The threads that parse the files of a run, at most as many as the machine gives cores. The memory guard of the tool reads the memory of the whole process, so it cannot tell which of several files parsed at once takes too much, and the threads hold memory while they wait too: while the pool has threads the guard asks the reader to end it instead (src/adapters/machine/step-record.ts). Every file then goes through the tool's own parse, one at a time, where a file that takes too much memory or time is named. A parse that takes too long, or whose objects outgrow the heap a thread may have, ends its thread alone.
export class ParsePool {
  ended = false;
  private readonly idle: Worker[] = [];
  private readonly loaded = new Map<Worker, Set<string>>();
  private readonly all = new Set<Worker>();
  private readonly waiting: Job[] = [];
  private readonly running = new Map<Worker, Job>();
  private next = 0;
  private lost = 0;

  constructor(private readonly of: PoolOf) {}

  parse(job: Omit<ParseJob, 'id'>): Promise<Parsed> {
    if (this.ended) return Promise.resolve(ALONE);
    return new Promise((settle) => {
      this.waiting.push({ id: this.next++, ...job, settle });
      this.of.onStart();
      this.pump();
    });
  }

  get hasThreads(): boolean {
    return this.all.size > 0;
  }

  // Whether a thread has parsed a file with this ending: a file of a language the pool has not met goes to the pool only with enough others to parse.
  knows(path: string): boolean {
    const key = extname(path);
    for (const keys of this.loaded.values()) if (keys.has(key)) return true;
    return false;
  }

  private pump(): void {
    while (this.waiting.length > 0) {
      const job = this.waiting[0]!;
      const key = extname(job.path);
      const worker = this.workerFor(key);
      if (worker === null) return;
      this.loaded.get(worker)!.add(key);
      this.waiting.shift();
      this.running.set(worker, job);
      job.timer = setTimeout(() => this.lose(worker), PARSE_MS);
      const { settle: _, timer: __, ...message } = job;
      worker.postMessage(message satisfies ParseJob);
    }
  }

  // Each thread loads the grammar of a language when it first parses one, and a grammar takes memory in every thread that holds it. So a file goes to an idle thread that has parsed its language, else to a new thread, else to any idle thread, and a repository of many languages loads each grammar in few threads.
  private workerFor(key: string): Worker | null {
    const knows = this.idle.findIndex((one) => this.loaded.get(one)!.has(key));
    if (knows >= 0) return this.idle.splice(knows, 1)[0]!;
    return this.all.size < this.of.size ? this.start() : (this.idle.pop() ?? null);
  }

  private start(): Worker {
    const { grammarDir, heap } = this.of;
    const worker = new Worker(PARSE_THREAD, {
      workerData: { grammarDir } satisfies ParseStart,
      resourceLimits: { maxOldGenerationSizeMb: heap / MiB, maxYoungGenerationSizeMb: YOUNG_MB },
      stdout: false,
      stderr: true,
    });
    // Kept off the standard error of the run (own-thread.ts says why). At the first line a thread writes there, Node holds the process until this stream ends, read or not, and unref() below no longer lets it go; a destroyed stream holds nothing.
    worker.stderr.destroy();
    this.all.add(worker);
    this.loaded.set(worker, new Set());
    worker.on('message', (message: unknown) => this.take(worker, message));
    worker.on('error', () => this.lose(worker));
    worker.on('exit', () => this.lose(worker));
    // After the listeners, since a listener for messages holds the process again: an idle pool must not keep a finished command from ending.
    worker.unref();
    return worker;
  }

  private take(worker: Worker, message: unknown): void {
    const answer = readParseAnswer(message);
    const job = this.running.get(worker);
    if (job === undefined || job.id !== answer.id) return;
    if (answer.parserFull === true || answer.parserBroke === true) return this.lose(worker);
    clearTimeout(job.timer);
    this.running.delete(worker);
    this.idle.push(worker);
    this.of.record.alive();
    job.settle(answer);
    this.pump();
  }

  private lose(worker: Worker): void {
    if (this.ended || !this.all.delete(worker)) return;
    if (++this.lost >= MOST_LOST) {
      this.all.add(worker);
      return void this.end();
    }
    const job = this.running.get(worker);
    this.running.delete(worker);
    this.loaded.delete(worker);
    const at = this.idle.indexOf(worker);
    if (at >= 0) this.idle.splice(at, 1);
    clearTimeout(job?.timer);
    // A thread that fails to end has left this pool all the same.
    void worker.terminate().catch(() => undefined);
    job?.settle(ALONE);
    this.pump();
  }

  async end(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    const left = [...this.running.values(), ...this.waiting];
    for (const job of left) clearTimeout(job.timer);
    this.running.clear();
    this.waiting.length = 0;
    // A thread that fails to end has left this pool all the same.
    await Promise.all([...this.all].map((worker) => worker.terminate().catch(() => undefined)));
    this.all.clear();
    for (const job of left) job.settle(ALONE);
  }
}
