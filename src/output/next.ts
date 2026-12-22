import { entryOf } from '../core/report/codes.js';
import { forCommand } from '../core/report/next-steps.js';
import type { ErrorItem } from '../core/report/shapes.js';
import { sortErrors } from '../core/report/sorting.js';
import type { Hide } from '../core/review/masking.js';

export function nextOfErrors(errors: ErrorItem[], command: string | null, hide: Hide): string {
  const [first] = sortErrors(errors);
  if (first === undefined) throw new Error('no error to take a next step from');
  const { code, file, message, next } = first;
  const step = next ?? entryOf(code).next({ file: file === null ? null : hide(file), message, command });
  return forCommand(step, command ?? 'check');
}

export function commandIn(text: string, given?: string): string | null {
  if (given !== undefined) return given;
  if (text.startsWith('lawcheck ')) return (text.split('  (')[0] ?? text);
  const after = /^run lawcheck [a-z]* ?as its usage line says: (lawcheck [^,;()]+)$/.exec(text);
  return after === null ? null : (after[1] ?? '').trim();
}
