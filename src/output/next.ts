import { entryOf } from '../core/report/codes.js';
import { forCommand } from '../core/report/next-steps.js';
import type { ErrorItem } from '../core/report/shapes.js';
import { sortErrors } from '../core/report/sorting.js';
import type { Hide } from '../core/review/masking.js';
import { present } from '../core/text/present.js';

export function nextOfErrors(errors: ErrorItem[], command: string | null, hide: Hide): string {
  const { code, file, message, next } = present(sortErrors(errors)[0]);
  const step = next ?? entryOf(code).next({ file: file === null ? null : hide(file), message, command });
  return forCommand(step, command ?? 'check');
}

export function commandIn(text: string, given?: string): string | null {
  if (given !== undefined) return given;
  if (text.startsWith('lawcheck ')) return present(text.split('  (')[0]);
  const after = /^run lawcheck [a-z]* ?as its usage line says: (lawcheck [^,;()]+)$/.exec(text);
  return after === null ? null : present(after[1]).trim();
}
