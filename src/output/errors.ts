import { WHY, placeOf } from '../core/report/codes.js';
import { Internal } from '../core/report/errors.js';
import type { ErrorItem } from '../core/report/shapes.js';
import type { Hide } from '../core/review/masking.js';
import { sortErrors } from '../core/report/sorting.js';
import { plain } from '../core/text/escapes.js';
import { plural } from '../core/text/numbers.js';
import { commandIn, nextOfErrors } from './next.js';
import { documentOf, shownPlace, shownWith } from './safe.js';
import type { Printing, Shown } from './safe.js';

export const TAP_VERSION = 'TAP version 14';

// TAP 14 reads # as the start of a directive and \ as its escape.
type Pasted = { lines?: readonly string[] };

const pasteOf = (errors: readonly ErrorItem[]): Pasted => (errors[0]?.lines === undefined ? {} : { lines: errors[0].lines });

export function tapEscaped(text: string): string {
  return text.replace(/[\\#]/g, '\\$&');
}

export interface PrintingErrors extends Printing {
  // The command that ran, or null when the program was started without one.
  command: string | null;
  // The most errors the text lists.
  limit?: number;
  // The reviewer calls made before the errors ended the run.
  calls?: number;
  // The findings of the rules that did not crash, as the JSON of a check gives them.
  others?: object[];
}

function errorLines(errors: ErrorItem[], limit: number, shown: Shown): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  const listed = errors.slice(0, limit);
  for (const { code, file, line, message, why } of listed) {
    const place = placeOf(file, line);
    lines.push(`${place === null || file === null ? '' : shownPlace(file, line, shown) + '  '}error[${code}]  ${shown(message)}`);
    if (seen.has(code)) continue;
    seen.add(code);
    lines.push(`  why:  ${why ?? WHY[code]}`);
  }
  if (errors.length > listed.length) lines.push(`... and ${plural(errors.length - listed.length, 'more error')} (lawcheck check lists all)`);
  return lines;
}

// The first line and the errors, for a report that goes on with the findings of other rules.
export function errorHead(errors: ErrorItem[], shown: Shown): string[] {
  const sorted = sortErrors(errors);
  return [`lawcheck: ERROR  ${plural(sorted.length, 'error')}`, '', ...errorLines(sorted, Infinity, shown)];
}

export function renderErrors(input: ErrorItem[], { json, hide, command, limit = Infinity, calls = 0, others }: PrintingErrors): string {
  const errors = sortErrors(input);
  const next = nextOfErrors(errors, command, hide);
  if (json) {
    return documentOf({
      schema: 'lawcheck-error/1',
      // Beside an empty list, so a program that reads findings alone does not take a broken law for a pass.
      result: 'error',
      errors: errors.map((e) => ({ code: e.code, file: e.file, line: e.line, message: e.message, why: e.why ?? WHY[e.code] })),
      findings: [],
      ...(others === undefined ? {} : { other_findings: others }),
      ...(calls === 0 ? {} : { calls_made: calls }),
      next: { command: commandIn(next, errors[0]?.command), text: next, ...pasteOf(errors) },
    });
  }
  const shown = shownWith(hide);
  const refused = errors.find((e) => e.code === 'unsupported-environment');
  const counted = `${plural(errors.length, 'error')}${calls === 0 ? '' : `, ${plural(calls, 'reviewer call')}`}`;
  const first = `lawcheck: ERROR  ${refused === undefined ? counted : shown(refused.message)}`;
  const pasted = (errors[0]?.lines ?? []).map(plain);
  return [first, '', ...errorLines(errors, limit, shown), '', `next: ${plain(next)}`, ...pasted].join('\n') + '\n';
}

// No rule has a result when the run gives no conclusion, so the first error stands alone.
export function renderBailOut(errors: ErrorItem[], hide: Hide): string {
  const [first] = sortErrors(errors);
  if (first === undefined) throw new Internal('no error to bail out with');
  const shown = shownWith(hide);
  const place = first.file === null ? '' : `${placeOf(shown(first.file), first.line)} `;
  return `${TAP_VERSION}\nBail out! ${tapEscaped(`${place}${first.code}: ${shown(first.message)}`)}\n`;
}
