import { Worker } from 'node:worker_threads';
import { heapFull, isHeapFull, Stop, stepTooSlow } from '../../core/report/errors.js';
import { isLarge, STEP_MS } from '../../core/report/limits.js';
import type { ScriptView } from '../../core/doors/readers.js';
import { readLargeAnswer } from '../../protocol/parse-thread.js';
import type { ParseAnswer, ParseJob, ParseStart, Wanted } from '../../protocol/parse-thread.js';
import type { StepRecord } from '../machine/step-record.js';
import { PARSE_THREAD } from '../own-files/package.js';
import { jobOf } from './choose-reader.js';
import { requireParser } from './unreadable.js';

// Node ends a thread whose heap is full by itself, and gives it 16 MiB more until it has ended. One collection of young objects may move as many as fit in their room into the heap, and past those 16 MiB V8 ends the whole process with SIGABRT. Node's own room is above that.
const OWN_YOUNG_MB = 24;

export interface AloneRead {
  // The name of the step, and the file it is about.
  what: string;
  file: string;
  view: ScriptView;
  tree: boolean;
  wanted: Wanted | undefined;
}

// Reads one file in a thread that ends with it: a large one, or one the pool could not take. The memory a parser has grown to stays with its thread, so in the thread of the command one large file would take its room from every file after it.
export class OwnThread {
  constructor(
    private readonly of: { grammarDir: string; record: StepRecord; makeRoom: () => Promise<void> },
  ) {}

  async read({ what, file, view, ...asked }: AloneRead): Promise<ParseAnswer> {
    const { grammarDir, record, makeRoom } = this.of;
    if (isLarge(view.content)) await makeRoom();
    record.step(what, file);
    const worker = new Worker(PARSE_THREAD, {
      workerData: { grammarDir } satisfies ParseStart,
      resourceLimits: { maxYoungGenerationSizeMb: OWN_YOUNG_MB },
      stdout: false,
      // The runtime of the parser prints `Aborted()` when it is full, beside the result of a run that may go on, and the answer of the thread says it already.
      stderr: true,
    });
    // The command waits here and shows that it is alive, so the watch on its steps does not see how long the thread takes.
    const slow = Promise.withResolvers<never>();
    const timer = setTimeout(() => slow.reject(new Stop([stepTooSlow(what, file)])), STEP_MS);
    try {
      return requireParser(await Promise.race([this.answerOf(worker, jobOf(view, asked)), slow.promise]), what, file);
    } catch (error) {
      throw isHeapFull(error) ? new Stop([heapFull(what, file)]) : error;
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  }

  private answerOf(worker: Worker, job: Omit<ParseJob, 'id'>): Promise<ParseAnswer> {
    return new Promise((settle, reject) => {
      // A reader that fails is an answer a rule is told of; one that ran out of memory says nothing about the file and ends the run.
      const failed = (error: unknown) => {
        if (isHeapFull(error)) reject(error);
        else settle({ id: 0, tree: null, failed: error instanceof Error ? error.message : 'the thread ended without an answer' });
      };
      worker.on('message', (message: unknown) => settle(readLargeAnswer(message)));
      worker.once('error', failed);
      worker.once('exit', failed);
      worker.postMessage({ id: 0, ...job } satisfies ParseJob);
    });
  }
}
