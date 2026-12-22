import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { FlatTree } from '../../protocol/flat-tree.js';
import { readParseAnswer } from '../../protocol/parse-thread.js';
import type { ParseJob, ParseStart } from '../../protocol/parse-thread.js';
import type { StepRecord } from '../machine/step-record.js';
import { PARSE_THREAD } from '../own-files/package.js';

// What a parse of the pool gives when the pool has ended: the caller then parses the file itself, in its turn and under the step that names the file.
export const ALONE = Symbol('alone');

// How long one file may take in the pool. A parse past it ends the pool, and the file is parsed again under its own step, where the limit of a step names it.
const PARSE_MS = 5_000;

type Parsed = FlatTree | null | typeof ALONE;

interface Job extends ParseJob {
  settle: (tree: Parsed) => void;
  timer?: NodeJS.Timeout;
}

interface PoolOf {
  grammarDir: string;
  size: number;
  record: StepRecord;
  onStart: () => void;
}

// The threads that parse the trees of a run, at most as many as the machine gives cores. The memory guard of the tool reads the memory of the whole process, so it cannot tell which of several files parsed at once takes too much, and the threads hold memory while they wait too: while the pool has threads the guard asks the reader to end it instead (src/adapters/machine/step-record.ts), and so does a parse that takes too long or a thread that fails. Every file then goes through the tool's own parse, one at a time, where a file that takes too much memory or time is named as before.
export class ParsePool {
  ended = false;
  private readonly idle: Worker[] = [];
  private readonly loaded = new Map<Worker, Set<string>>();
  private readonly all = new Set<Worker>();
  private readonly waiting: Job[] = [];
  private readonly running = new Map<Worker, Job>();
  private next = 0;

  constructor(private readonly of: PoolOf) {}

  parse(path: string, content: string, language: string | undefined): Promise<Parsed> {
    if (this.ended) return Promise.resolve(ALONE);
    return new Promise((settle) => {
      this.waiting.push({ id: this.next++, path, content, ...(language === undefined ? {} : { language }), settle });
      this.of.onStart();
      this.pump();
    });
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
      job.timer = setTimeout(() => void this.end(), PARSE_MS);
      worker.postMessage({ id: job.id, path: job.path, content: job.content, language: job.language } satisfies ParseJob);
    }
  }

  // Each thread loads the grammar of a language when it first parses one, and a grammar takes memory in every thread that holds it. So a file goes to an idle thread that has parsed its language, else to a new thread, else to any idle thread, and a repository of many languages loads each grammar in few threads.
  private workerFor(key: string): Worker | null {
    const knows = this.idle.findIndex((one) => this.loaded.get(one)!.has(key));
    if (knows >= 0) return this.idle.splice(knows, 1)[0]!;
    return this.all.size < this.of.size ? this.start() : (this.idle.pop() ?? null);
  }

  private start(): Worker {
    const { grammarDir } = this.of;
    const worker = new Worker(PARSE_THREAD, { workerData: { grammarDir } satisfies ParseStart, stdout: false, stderr: false });
    this.all.add(worker);
    this.loaded.set(worker, new Set());
    worker.on('message', (message: unknown) => this.take(worker, message));
    worker.on('error', () => void this.end());
    worker.on('exit', () => {
      if (!this.ended) void this.end();
    });
    // After the listeners, since a listener for messages holds the process again: an idle pool must not keep a finished command from ending.
    worker.unref();
    return worker;
  }

  private take(worker: Worker, message: unknown): void {
    const { id, tree } = readParseAnswer(message);
    const job = this.running.get(worker);
    if (job === undefined || job.id !== id) return;
    clearTimeout(job.timer);
    this.running.delete(worker);
    this.idle.push(worker);
    this.of.record.alive();
    job.settle(tree);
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
