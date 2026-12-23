import { memoryTotal } from './adapters/machine/capacity.js';
import { errorItem } from './core/report/errors.js';
import { thenAgain, typesRead, withoutFile } from './core/report/next-steps.js';
import { MEMORY_BYTES, MEMORY_RESERVE_BYTES, runBound } from './core/report/limits.js';
import type { MemoryCase } from './core/report/limits.js';
import type { ErrorItem } from './core/report/shapes.js';
import { mib } from './core/text/numbers.js';

export function memoryError(found: Exclude<MemoryCase, null>, what: string, file: string | null, command: string): ErrorItem {
  const error = (of: string | null, message: string, step: string): ErrorItem => {
    return errorItem('memory-too-large', `${message} while ${what}`, { file: of, next: thenAgain(step, command) });
  };
  if (found === 'system' || found === 'system-file') {
    const full = `the system had less than ${mib(MEMORY_RESERVE_BYTES)} of memory left`;
    if (found === 'system-file' && file !== null) return error(file, full, `${withoutFile(file, what)}, or free memory on this machine`);
    return error(null, full, 'free memory on this machine, or run Lawcheck where it has more');
  }
  const bound = runBound(memoryTotal());
  const passed = `the run passed the ${mib(bound)} of memory it may hold`;
  if (found === 'file' && file !== null) return error(file, passed, withoutFile(file, what));
  // Past this cap a machine with more memory gives a run no more of it.
  const elsewhere = bound < MEMORY_BYTES ? ', or run Lawcheck where it may hold more memory' : '';
  return error(null, passed, `narrow ${typesRead(what)} in .lawcheck/law.yaml${elsewhere}`);
}
