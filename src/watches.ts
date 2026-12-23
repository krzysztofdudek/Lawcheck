import { heapFull, stepTooSlow } from './core/report/errors.js';
import { availableNow, limitsAbove, memoryTotal, memoryRoom } from './adapters/machine/capacity.js';
import { askPoolToEnd } from './adapters/machine/step-record.js';
import { MEMORY_CHECK_MS, MEMORY_RESERVE_BYTES, STEP_MS, memoryCase, tookMuch } from './core/report/limits.js';
import type { ErrorItem } from './core/report/shapes.js';
import { memoryError } from './memory-error.js';
import { lastStep, memoryOf } from './protocol/progress-layout.js';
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

// A system with almost nothing left would end the run without a word, so then the run does not wait for what it gives back.
export function mayWait({ waited, grown, available }: { waited: number; grown: number; available: number | null }): boolean {
  if (available !== null && available < MEMORY_RESERVE_BYTES / 2) return false;
  return waited < GIVE_BACK_MS && grown <= GIVE_BACK_GROWTH;
}

interface Reading {
  rss: number;
  available: number | null;
}

function readingNow(): () => Reading {
  const above = limitsAbove();
  return () => ({ rss: process.memoryUsage.rss(), available: availableNow(process.platform, above) });
}

// What the file that took the most still holds while the run is at another one.
interface Taken {
  file: string;
  grown: number;
  lost: number;
}

export class MemoryReads {
  private readonly total = memoryTotal();
  // The most the process has gained under the file of the last step. Its memory falls before the end of a thread is told, so the gain of that moment would not name the file.
  private mostGrowth = 0;
  private file: string | null = null;
  private fileRss = 0;
  private fileAvailable: number | null = null;
  private largest: Taken | null = null;
  private lastRss = 0;
  private lastAvailable: number | null = null;
  private askedAt = 0;
  private askedRss = 0;

  constructor(
    private readonly progress: SharedArrayBuffer,
    private readonly command: string,
    private readonly read: () => Reading = readingNow(),
  ) {}

  next(): ErrorItem | null {
    let reading: Reading;
    try {
      reading = this.read();
    } catch {
      // Linux reads it from a file, which cannot be opened with no handle left; the step that needs one fails and names that.
      return null;
    }
    const { rss, available } = reading;
    const last = lastStep(this.progress);
    this.largestGivesBack(reading);
    // Several steps in a row about one file count as one, since each adds to what the file takes.
    if (last.file === null || last.file !== this.file) this.turnTo(last.file, reading);
    const stepGrowth = last.file === null ? null : rss - this.fileRss;
    this.mostGrowth = Math.max(this.mostGrowth, stepGrowth ?? 0);
    const systemLoss = last.file === null || available === null || this.fileAvailable === null ? null : this.fileAvailable - available;
    const found = memoryCase({ rss, stepGrowth, systemLoss, available, total: this.total, asked: this.asked() });
    if (found === null || this.givesBack(rss, available)) return null;
    return memoryError(found, { ...last, command: this.command, room: memoryRoom(this.asked(), this.total) });
  }

  private asked(): number | undefined {
    return memoryOf(this.progress)[0] || undefined;
  }

  // The run comes back to a large file after a short step about another, such as one it reads for its names. The file then still counts with what it took and has not given back.
  private turnTo(file: string | null, { rss, available }: Reading): void {
    const lost = this.fileAvailable === null || available === null ? 0 : this.fileAvailable - available;
    const left = this.file === null ? null : { file: this.file, grown: rss - this.fileRss, lost };
    if (left !== null && (left.file === this.largest?.file || left.grown > (this.largest?.grown ?? 0))) this.largest = left;
    const back = file !== null && this.largest?.file === file ? this.largest : null;
    this.file = file;
    this.mostGrowth = 0;
    this.fileRss = rss - Math.max(0, back?.grown ?? 0);
    this.fileAvailable = available === null ? null : available + Math.max(0, back?.lost ?? 0);
  }

  private largestGivesBack({ rss, available }: Reading): void {
    const { largest, lastRss, lastAvailable } = this;
    this.lastRss = rss;
    this.lastAvailable = available;
    if (largest === null || largest.file === this.file) return;
    largest.grown -= Math.max(0, lastRss - rss);
    if (available !== null && lastAvailable !== null) largest.lost -= Math.max(0, available - lastAvailable);
  }

  // The error of a command whose JavaScript ran out of the memory Node gives it.
  heapError(): ErrorItem {
    const { what, file } = lastStep(this.progress);
    return heapFull(what, tookMuch(this.mostGrowth, memoryRoom(this.asked(), this.total).bound) ? file : null);
  }

  // While the reader of trees keeps trees or parses several files at once on its threads, it gives that memory back first, and the run ends only if its memory is still too large then, under a step that names one file.
  // The memory it gave back leaves the process a moment later, so for GIVE_BACK_MS after the ask the run ends only if it has grown by GIVE_BACK_GROWTH since the ask. A reader that grows inside one call keeps the command from answering the ask at all, and that growth ends the run within milliseconds, under the step that names the file.
  private givesBack(rss: number, available: number | null): boolean {
    if (askPoolToEnd(this.progress) === 'asked') {
      this.askedAt = Date.now();
      this.askedRss = rss;
    }
    return mayWait({ waited: Date.now() - this.askedAt, grown: rss - this.askedRss, available });
  }
}

// A reader of uses can grow by megabytes a millisecond and cannot be stopped from within, so the memory of the whole process is read from here, often, and the run ends before the system ends it.
// It gives what names the memory-too-large error of a command that Node itself ended for its memory.
export function watchMemory(progress: SharedArrayBuffer, ending: RunEnding, command: string): () => ErrorItem {
  const reads = new MemoryReads(progress, command);
  const watch = setInterval(() => {
    const error = ending.writing ? null : reads.next();
    if (error === null) return;
    clearInterval(watch);
    ending.fail(error);
  }, MEMORY_CHECK_MS);
  watch.unref();
  return () => reads.heapError();
}
