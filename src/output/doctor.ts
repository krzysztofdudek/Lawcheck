import type { Next } from '../core/report/shapes.js';
import type { Hide } from '../core/review/masking.js';
import { plural } from '../core/text/numbers.js';
import { documentOf, shownWith } from './safe.js';

export type State = 'ok' | 'note' | 'fail' | 'skip';

export interface Check {
  id: string;
  state: State;
  message: string;
  details?: string[];
  next: Next | null;
}

export function doctorJson(checks: Check[]): string {
  const failed = checks.some((check) => check.state === 'fail');
  return documentOf({ schema: 'lawcheck-doctor/0', result: failed ? 'fail' : 'pass', checks });
}

// refused is the message of an environment Lawcheck does not run in, or null.
export function doctorText(checks: Check[], refused: string | null, hide: Hide): string {
  const shown = shownWith(hide);
  const problems = checks.filter((c) => c.state === 'fail').length;
  const notes = checks.filter((c) => c.state === 'note').length;
  const notePart = notes === 0 ? '' : `, ${plural(notes, 'note')}`;
  const count = plural(checks.length, 'check');
  const first = problems === 0 ? `lawcheck: PASS  ${count}${notePart}` : `lawcheck: FAIL  ${count}, ${plural(problems, 'problem')}${notePart}`;
  const lines = [refused === null ? first : `lawcheck: ERROR  ${refused}`, ''];
  for (const check of checks) {
    lines.push(`${check.state}  ${check.id}  ${shown(check.message)}`);
    for (const detail of check.details ?? []) lines.push(`  ${shown(detail)}`);
    if ((check.state === 'note' || check.state === 'fail') && check.next !== null) lines.push(`  next: ${shown(check.next.text)}`);
  }
  return lines.join('\n') + '\n';
}
