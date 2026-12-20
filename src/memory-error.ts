import { totalmem } from 'node:os';
import { MEMORY_RESERVE_BYTES, STEP_MEMORY_BYTES, runBound } from './core/report/limits.js';
import type { MemoryCase } from './core/report/limits.js';
import type { ErrorItem } from './core/report/shapes.js';
import { mib } from './core/text/numbers.js';

interface Asker {
  // The types whose files the rule that asked judges.
  types: string;
  keep: string;
}

function askerOf(what: string): Asker | null {
  const asker = / for the (script rule|companion of the reviewer rule) ([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(what);
  if (asker === null) return null;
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
  const call = what.startsWith('reading the tree') ? 'tree()' : 'uses()';
  return `leave ${file} out of ${asker.types}, or ${asker.keep} from calling ${call} on it`;
}

// Each case names a step the user can take: a file whose uses are read leaves the types with may_use, or the types of the rule that read them; a file read only for what it declares leaves the files git lists; a run or a machine short of memory gets more of it.
export function memoryError(found: Exclude<MemoryCase, null>, what: string, file: string | null, command: string): ErrorItem {
  const error = (of: string | null, message: string, step: string): ErrorItem => {
    return { code: 'memory-too-large', file: of, line: null, message: `${message} while ${what}`, next: `${step}, then run lawcheck ${command} again` };
  };
  const asker = askerOf(what);
  if (found === 'file' && file !== null) {
    return error(file, `the run grew by more than the ${mib(STEP_MEMORY_BYTES)} of memory one file may add`, withoutFile(file, what, asker));
  }
  if (found === 'run') {
    const types = asker?.types ?? 'the types whose may_use is in force';
    const step = `narrow ${types} in .lawcheck/law.yaml, or run Lawcheck where it may hold more memory`;
    return error(null, `the run passed the ${mib(runBound(totalmem()))} of memory it may hold`, step);
  }
  const step = 'free memory on this machine, or run Lawcheck where it has more';
  return error(null, `the system had less than ${mib(MEMORY_RESERVE_BYTES)} of memory left`, step);
}
