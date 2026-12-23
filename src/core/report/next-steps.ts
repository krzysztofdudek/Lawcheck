import { mib } from '../text/numbers.js';
import { CONFIG } from './paths.js';

// Every next step that ends in another command is written here, so the text an agent acts on has one form.
const CHECK = 'lawcheck check';

export function andThen(step: string, after: string): string {
  return `${step}, then ${after}`;
}

export function thenRun(step: string, command: string): string {
  return andThen(step, `run ${command}`);
}

export function thenCheck(step: string): string {
  return thenRun(step, CHECK);
}

export function thenAgain(step: string, command: string): string {
  return thenRun(step, `lawcheck ${command} again`);
}

export function forCommand(text: string, command: string): string {
  if (command === 'check') return text;
  const at = text.indexOf(`then run ${CHECK}`);
  return at < 0 ? text : `${text.slice(0, at)}then run lawcheck ${command} again`;
}

interface Asker {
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

// What a run may hold, and the most it could hold on this machine, in bytes.
export interface MemoryRoom {
  bound: number;
  allowed: number;
}

// The settings are the user's, so an agent asks for the number and never writes it.
export function moreMemory({ bound, allowed }: MemoryRoom): string {
  if (bound >= allowed) return 'run Lawcheck on a machine with more memory';
  return `ask the user to raise memory in ${CONFIG} (this machine allows ${mib(allowed)})`;
}

// The next step where one file is too much for the step that reads it.
export function withoutFile(file: string, what: string): string {
  if (what.startsWith('reading what')) {
    return `keep ${file} out of the files git lists here (git rm --cached, and a line in .gitignore), since Lawcheck reads it for what it declares`;
  }
  const asker = askerOf(what);
  const call = /^(?:reading|resolving) the (tree|uses)\b/.exec(what)?.[1];
  // Only explain --tree reads a tree no rule asked for, and it reads any file, whatever its type.
  if (what.startsWith('printing the tree') || (call === 'tree' && asker === null)) return 'take a smaller file of the same language';
  if (call === undefined) {
    if (asker !== null) return `leave ${file} out of ${asker.types}`;
    return `ask the user to leave ${file} out of the types with a pattern that starts with ! in .lawcheck/law.yaml`;
  }
  if (asker === null) return `leave ${file} out of the types whose may_use is in force`;
  return `leave ${file} out of ${asker.types}, or ${asker.keep} from calling ${call}() on it`;
}
