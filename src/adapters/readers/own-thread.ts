import { Worker } from 'node:worker_threads';
import { heapFull, isHeapFull, Stop, stepTooSlow } from '../../core/report/errors.js';
import { STEP_MS } from '../../core/report/limits.js';
import type { ScriptView } from '../../core/doors/readers.js';
import type { FoundInFile } from '../../parser/found-in.js';
import type { FlatTree } from '../../protocol/flat-tree.js';
import { readLargeAnswer } from '../../protocol/parse-thread.js';
import type { ParseAnswer, ParseJob, ParseStart, Wanted } from '../../protocol/parse-thread.js';
import type { StepRecord } from '../machine/step-record.js';
import { PARSE_THREAD } from '../own-files/package.js';
import { languageBesideEnding } from './choose-reader.js';

export interface LargeRead {
  // The name of the step, and the file it is about.
  what: string;
  file: string;
  view: ScriptView;
}

type Asked = Pick<ParseJob, 'wanted'>;

function jobOf(view: ScriptView, asked: Asked): ParseJob {
  const beside = languageBesideEnding(view);
  return { id: 0, path: view.parsePath, content: view.content, ...(beside === undefined ? {} : { language: beside }), ...asked };
}

// Reads a large file in a thread that ends with it. The memory a parser has grown to stays with its thread, so in the thread of the command one large file would take its room from every file after it.
export class OwnThread {
  constructor(
    private readonly of: { grammarDir: string; record: StepRecord; makeRoom: () => Promise<void> },
  ) {}

  async tree(read: LargeRead): Promise<FlatTree | null> {
    return (await this.read(read, {})).tree;
  }

  async found(read: LargeRead, asked: Pick<Wanted, 'uses' | 'declarations'>): Promise<FoundInFile> {
    const wanted = { file: read.file, language: read.view.language, ...asked };
    const { found, failed } = await this.read<FoundInFile>(read, { wanted });
    if (found === undefined) throw new Error(failed ?? 'the thread gave nothing');
    return found;
  }

  private async read<Found>({ what, file, view }: LargeRead, asked: Asked): Promise<ParseAnswer<Found>> {
    const { grammarDir, record, makeRoom } = this.of;
    await makeRoom();
    record.step(what, file);
    const worker = new Worker(PARSE_THREAD, { workerData: { grammarDir } satisfies ParseStart, stdout: false, stderr: false });
    // The command waits here and shows that it is alive, so the watch on its steps does not see how long the thread takes.
    const slow = Promise.withResolvers<never>();
    const timer = setTimeout(() => slow.reject(new Stop([stepTooSlow(what, file)])), STEP_MS);
    try {
      return await Promise.race([this.answerOf<Found>(worker, jobOf(view, asked)), slow.promise]);
    } catch (error) {
      throw isHeapFull(error) ? new Stop([heapFull(what, file)]) : error;
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  }

  private answerOf<Found>(worker: Worker, job: ParseJob): Promise<ParseAnswer<Found>> {
    return new Promise((settle, reject) => {
      // A reader that fails is an answer a rule is told of; one that ran out of memory says nothing about the file and ends the run.
      const failed = (error: unknown) => {
        if (isHeapFull(error)) reject(error);
        else settle({ id: 0, tree: null, failed: error instanceof Error ? error.message : 'the thread ended without an answer' });
      };
      worker.on('message', (message: unknown) => settle(readLargeAnswer<Found>(message)));
      worker.once('error', failed);
      worker.once('exit', failed);
      worker.postMessage(job);
    });
  }
}
