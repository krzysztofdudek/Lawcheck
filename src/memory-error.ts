import { errorItem } from './core/report/errors.js';
import { moreMemory, readingLess, thenAgain, withoutFile } from './core/report/next-steps.js';
import type { MemoryRoom } from './core/report/next-steps.js';
import { MEMORY_RESERVE_BYTES } from './core/report/limits.js';
import type { MemoryCase } from './core/report/limits.js';
import type { ErrorItem } from './core/report/shapes.js';
import { mib } from './core/text/numbers.js';

interface Ended {
  what: string;
  file: string | null;
  command: string;
  room: MemoryRoom;
}

export function memoryError(found: Exclude<MemoryCase, null>, { what, file, command, room }: Ended): ErrorItem {
  const error = (of: string | null, message: string, step: string): ErrorItem => {
    return errorItem('memory-too-large', `${message} while ${what}`, { file: of, next: thenAgain(step, command) });
  };
  if (found === 'system' || found === 'system-file') {
    const full = `the system had less than ${mib(MEMORY_RESERVE_BYTES)} of memory left`;
    if (found === 'system-file' && file !== null) return error(file, full, `${withoutFile(file, what)}, or free memory on this machine`);
    return error(null, full, 'free memory on this machine, or run Lawcheck where it has more');
  }
  const passed = `the run passed the ${mib(room.bound)} of memory it may hold`;
  const more = moreMemory(room);
  const less = found === 'file' && file !== null ? withoutFile(file, what) : readingLess(what);
  // A run lets each portion go, so narrower types would not help one that passed its memory at no one file.
  return error(found === 'file' ? file : null, passed, less === null ? more : `${less}, or ${more}`);
}
