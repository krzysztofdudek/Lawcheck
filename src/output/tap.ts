import { placeOf } from '../core/report/codes.js';
import { Internal } from '../core/report/errors.js';
import type { ErrorItem, Finding, Report, ResultLine } from '../core/report/shapes.js';
import { sortErrors } from '../core/report/sorting.js';
import type { Hide } from '../core/review/masking.js';
import { digits, plural } from '../core/text/numbers.js';
import { shownPlace, shownWith } from './safe.js';
import type { Shown } from './safe.js';

const VERSION = 'TAP version 14';
// The most findings listed under one line.
const LISTED = 50;

// TAP 14 reads # as the start of a directive and \ as its escape.
function tapEscaped(text: string): string {
  return text.replace(/[\\#]/g, '\\$&');
}

// A JSON string is a double-quoted string of YAML, but for the two characters YAML does not print at all.
function yamlString(text: string): string {
  return JSON.stringify(text).replace(/[\ufffe\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

// A plain "not ok" stands for a finding that fails the run, so a line without one is ok or says why it does not fail.
function todoOf(line: ResultLine, found: Finding[]): string {
  if (line.advisory) return `advisory, ${plural(found.length, 'finding')}`;
  const debt = found.filter((finding) => finding.debt).length;
  const warnings = found.length - debt;
  const said = [warnings === 0 ? '' : plural(warnings, 'warning'), debt === 0 ? '' : `${plural(debt, 'finding')} in debt`];
  return said.filter((part) => part !== '').join(', ');
}

function failureLines(errors: Finding[], shown: Shown): string[] {
  const files = new Set(errors.map((finding) => finding.file)).size;
  const listed = errors.slice(0, LISTED).map(({ file, line, message, before }) => {
    const rose = before === undefined ? '' : `; ${digits(before)} before this change`;
    return `    - ${yamlString(`${shownPlace(file, line, shown)}  ${shown(message)}${rose}`)}`;
  });
  const rest = errors.length - listed.length;
  const more = rest === 0 ? [] : [`  more: ${rest}`];
  return ['  ---', `  message: ${plural(errors.length, 'error')} in ${plural(files, 'file')}`, '  findings:', ...listed, ...more, '  ...'];
}

function linesOfResult(line: ResultLine, number: number, found: Finding[], shown: Shown): string[] {
  const name = `${number} - ${tapEscaped(line.name)}`;
  const errors = found.filter((finding) => finding.severity === 'error');
  if (errors.length > 0) return [`not ok ${name}`, ...failureLines(errors, shown)];
  if (found.length > 0) return [`not ok ${name} # TODO ${todoOf(line, found)}`];
  return [line.skip === null ? `ok ${name}` : `ok ${name} # SKIP ${line.skip}`];
}

export function renderTap(report: Report, lines: ResultLine[], hide: Hide): string {
  const byName = new Map<string, Finding[]>(lines.map(({ name }) => [name, []]));
  for (const finding of [...report.findings, ...report.debt]) {
    const found = byName.get(finding.rule ?? finding.code);
    if (found === undefined) throw new Internal(`no line holds the findings of ${finding.rule ?? finding.code}`);
    found.push(finding);
  }
  const shown = shownWith(hide);
  const results = lines.flatMap((line, at) => linesOfResult(line, at + 1, byName.get(line.name) ?? [], shown));
  return [VERSION, `1..${lines.length}`, ...results].join('\n') + '\n';
}

// No rule has a result when the run gives no conclusion, so the first error stands alone.
export function renderBailOut(errors: ErrorItem[], hide: Hide): string {
  const [first] = sortErrors(errors);
  if (first === undefined) throw new Internal('no error to bail out with');
  const shown = shownWith(hide);
  const place = first.file === null ? '' : `${placeOf(shown(first.file), first.line)} `;
  return `${VERSION}\nBail out! ${tapEscaped(`${place}${first.code}: ${shown(first.message)}`)}\n`;
}
