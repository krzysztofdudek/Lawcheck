import { errorItem } from './core/report/errors.js';
import { totalmem } from 'node:os';
import { availableNow } from './adapters/machine/capacity.js';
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
    const message = `one step of the run took more than ${STEP_MS / 1000} seconds without an end: ${last.what}`;
    ending.fail(errorItem('step-too-slow', message));
  }, 1000);
  watch.unref();
}

class MemoryReads {
  private readonly total = totalmem();
  private stepAt = -1;
  private stepRss = 0;
  private askedAt = 0;
  private askedRss = 0;

  constructor(
    private readonly progress: SharedArrayBuffer,
    private readonly command: string,
  ) {}

  next(): ErrorItem | null {
    let rss: number;
    try {
      rss = process.memoryUsage.rss();
    } catch {
      // Linux reads it from a file, which cannot be opened with no handle left; the step that needs one fails and names that.
      return null;
    }
    const last = lastStep(this.progress);
    if (last.at !== this.stepAt) {
      this.stepAt = last.at;
      this.stepRss = rss;
    }
    const stepGrowth = last.file === null ? null : rss - this.stepRss;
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
