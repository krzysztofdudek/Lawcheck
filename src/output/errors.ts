import { WHY, placeOf } from '../core/report/codes.js';
import type { ErrorItem } from '../core/report/shapes.js';
import { sortErrors } from '../core/report/sorting.js';
import { plain } from '../core/text/escapes.js';
import { plural } from '../core/text/numbers.js';
import { commandIn, nextOfErrors } from './next.js';
import { documentOf, shownPlace, shownWith } from './safe.js';
import type { Printing, Shown } from './safe.js';

export interface PrintingErrors extends Printing {
  // The command that ran, or null when the program was started without one.
  command: string | null;
  // The most errors the text lists.
  limit?: number;
  // The reviewer calls made before the errors ended the run.
  calls?: number;
}

function errorLines(errors: ErrorItem[], limit: number, shown: Shown): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  const listed = errors.slice(0, limit);
  for (const { code, file, line, message } of listed) {
    const place = placeOf(file, line);
    lines.push(`${place === null || file === null ? '' : shownPlace(file, line, shown) + '  '}error[${code}]  ${shown(message)}`);
    if (seen.has(code)) continue;
    seen.add(code);
    lines.push(`  why:  ${WHY[code]}`);
  }
  if (errors.length > listed.length) lines.push(`... and ${plural(errors.length - listed.length, 'more error')} (lawcheck check lists all)`);
  return lines;
}

export function renderErrors(input: ErrorItem[], { json, hide, command, limit = Infinity, calls = 0 }: PrintingErrors): string {
  const errors = sortErrors(input);
  const next = nextOfErrors(errors, command, hide);
  if (json) {
    return documentOf({
      schema: 'lawcheck-error/1',
      // Beside an empty list, so a program that reads findings alone does not take a broken law for a pass.
      result: 'error',
      errors: errors.map((e) => ({ code: e.code, file: e.file, line: e.line, message: e.message, why: WHY[e.code] })),
      findings: [],
      ...(calls === 0 ? {} : { calls_made: calls }),
      next: { command: commandIn(next, errors[0]?.command), text: next },
    });
  }
  const shown = shownWith(hide);
  const refused = errors.find((e) => e.code === 'unsupported-environment');
  const counted = `${plural(errors.length, 'error')}${calls === 0 ? '' : `, ${plural(calls, 'reviewer call')}`}`;
  const first = `lawcheck: ERROR  ${refused === undefined ? counted : shown(refused.message)}`;
  return [first, '', ...errorLines(errors, limit, shown), '', `next: ${plain(next)}`].join('\n') + '\n';
}
