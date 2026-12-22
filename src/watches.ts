import { stepTooSlow } from './core/report/errors.js';
import { availableNow, memoryTotal } from './adapters/machine/capacity.js';
import { askPoolToEnd } from './adapters/machine/step-record.js';
import { MEMORY_CHECK_MS, STEP_MS, memoryCase } from './core/report/limits.js';
import type { ErrorItem } from './core/report/shapes.js';
import { memoryError } from './memory-error.js';
import { lastStep } from './protocol/progress-layout.js';
import type { RunEnding } from './run-ending.js';

// How long the reader of trees has to give back its kept trees and its threads once the memory guard asked, and the process to let that memory go, before the run ends as it would without them.
const GIVE_BACK_MS = 3_000;
const GIVE_BACK_GROWTH = 64 * 1024 * 1024;

export function watchSteps(progress: SharedArrayBuffer, ending: RunEnding): void {
  const watch = setInterval(() => {
    const last = lastStep(progress);
    if (ending.writing || Date.now() - last.at <= STEP_MS) return;
    clearInterval(watch);
    ending.fail(stepTooSlow(last.what, last.file));
  }, 1000);
  watch.unref();
}

class MemoryReads {
  private readonly total = memoryTotal();
  private file: string | null = null;
  private fileRss = 0;
  private askedAt = 0;
  private askedRss = 0;

  constructor(
    private readonly progress: SharedArrayBuffer,
    private readonly command: string,
  ) {}

  next(): ErrorItem | null {
    const rss = process.memoryUsage.rss();
    const last = lastStep(this.progress);
    // Several steps in a row about one file count as one, since each adds to what the file takes.
    if (last.file === null || last.file !== this.file) {
      this.file = last.file;
      this.fileRss = rss;
    }
    const stepGrowth = last.file === null ? null : rss - this.fileRss;
    const found = memoryCase({ rss, stepGrowth, available: availableNow(), total: this.total });
    if (found === null || this.givesBack(rss)) return null;
    return memoryError(found, last.what, last.file, this.command);
  }

  // While the reader of trees keeps trees or parses several files at once on its threads, it gives that memory back first, and the run ends only if its memory is still too large then, under a step that names one file.
  // The memory it gave back leaves the process a moment later, so for GIVE_BACK_MS after the ask the run ends only if it has grown by GIVE_BACK_GROWTH since the ask. A reader that grows inside one call keeps the command from answering the ask at all, and that growth ends the run within milliseconds, under the step that names the file.
  private givesBack(rss: number): boolean {
    if (askPoolToEnd(this.progress) === 'asked') {
      this.askedAt = Date.now();
      this.askedRss = rss;
    }
    return Date.now() - this.askedAt < GIVE_BACK_MS && rss <= this.askedRss + GIVE_BACK_GROWTH;
  }
}

// A reader of uses can grow by megabytes a millisecond and cannot be stopped from within, so the memory of the whole process is read from here, often, and the run ends before the system ends it.
export function watchMemory(progress: SharedArrayBuffer, ending: RunEnding, command: string): void {
  const reads = new MemoryReads(progress, command);
  const watch = setInterval(() => {
    const error = ending.writing ? null : reads.next();
    if (error === null) return;
    clearInterval(watch);
    ending.fail(error);
  }, MEMORY_CHECK_MS);
  watch.unref();
}
