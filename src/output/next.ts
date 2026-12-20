import { entryOf } from '../core/report/codes.js';
import type { ErrorItem } from '../core/report/shapes.js';
import { sortErrors } from '../core/report/sorting.js';
import type { Hide } from '../core/review/masking.js';

export function forCommand(text: string, command: string): string {
  if (command === 'check') return text;
  const at = text.indexOf('then run lawcheck check');
  return at < 0 ? text : `${text.slice(0, at)}then run lawcheck ${command} again`;
}

// The step of the first error, as the errors are listed: the one line that every list of errors ends with.
export function nextOfErrors(errors: ErrorItem[], command: string | null, hide: Hide): string {
  const { code, file, message, next } = sortErrors(errors)[0]!;
  const step = next ?? entryOf(code).next({ file: file === null ? null : hide(file), message, command });
  return forCommand(step, command ?? 'check');
}

// The command a next line asks to run first, or null when its first step is no command, such as installing Node or passing a base: one its error names, else a line that is a Lawcheck command, or one whose only step is the command after its colon.
export function commandIn(text: string, given?: string): string | null {
  if (given !== undefined) return given;
  if (text.startsWith('lawcheck ')) return text.split('  (')[0]!;
  const after = /^run lawcheck [a-z]* ?as its usage line says: (lawcheck [^,;()]+)$/.exec(text);
  return after === null ? null : after[1]!.trim();
}
