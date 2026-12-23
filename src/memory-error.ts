import { errorItem } from './core/report/errors.js';
import { thenAgain } from './core/report/next-steps.js';
import { totalmem } from 'node:os';
import { MEMORY_RESERVE_BYTES, STEP_MEMORY_BYTES, runBound } from './core/report/limits.js';
import type { MemoryCase } from './core/report/limits.js';
import type { ErrorItem } from './core/report/shapes.js';
import { mib } from './core/text/numbers.js';

interface Asker {
  // Null for a rule about the whole project, which no type lists.
  types: string | null;
  keep: string;
}

function askerOf(what: string): Asker | null {
  const asker = / for the (script rule|companion of the reviewer rule|project-wide rule) ([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(what);
  if (asker === null) return null;
  if (asker[1] === 'project-wide rule') return { types: null, keep: `keep the rule ${asker[2]}` };
  const script = asker[1] === 'script rule';
  return {
    types: `the types whose files the ${script ? 'script' : 'reviewer'} rule ${asker[2]} judges`,
    keep: script ? 'keep the rule' : 'keep its companion',
  };
}

function withoutFile(file: string, what: string, asker: Asker | null): string {
  if (what.startsWith('reading what')) {
    return `keep ${file} out of the files git lists here (git rm --cached, and a line in .gitignore), since Lawcheck reads it for what it declares`;
  }
  if (asker === null) return `leave ${file} out of the types whose may_use is in force`;
  const call = what.startsWith('reading the tree') ? 'tree()' : what.startsWith(`reading ${file} `) ? 'read()' : 'uses()';
  if (asker.types === null) return `${asker.keep} from calling ${call} on ${file}`;
  return `leave ${file} out of ${asker.types}, or ${asker.keep} from calling ${call} on it`;
}

export function memoryError(found: Exclude<MemoryCase, null>, what: string, file: string | null, command: string): ErrorItem {
  const error = (of: string | null, message: string, step: string): ErrorItem => {
    return errorItem('memory-too-large', `${message} while ${what}`, { file: of, next: thenAgain(step, command) });
  };
  const asker = askerOf(what);
  if (found === 'file' && file !== null) {
    return error(file, `the run grew by more than the ${mib(STEP_MEMORY_BYTES)} of memory one file may add`, withoutFile(file, what, asker));
  }
  if (found === 'run') {
    const types = asker === null ? 'the types whose may_use is in force' : asker.types;
    const less = types === null ? `${asker?.keep} from reading so much` : `narrow ${types} in .lawcheck/law.yaml`;
    const step = `${less}, or run Lawcheck where it may hold more memory`;
    return error(null, `the run passed the ${mib(runBound(totalmem()))} of memory it may hold`, step);
  }
  const step = 'free memory on this machine, or run Lawcheck where it has more';
  return error(null, `the system had less than ${mib(MEMORY_RESERVE_BYTES)} of memory left`, step);
}
