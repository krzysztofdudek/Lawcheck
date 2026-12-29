import { Internal } from '../core/report/errors.js';
import type { Finding, Report, ResultLine } from '../core/report/shapes.js';
import type { Hide } from '../core/review/masking.js';
import { digits, plural } from '../core/text/numbers.js';
import { TAP_VERSION, tapEscaped } from './errors.js';
import { shownPlace, shownWith } from './safe.js';
import type { Shown } from './safe.js';

// The most findings listed under one line.
const LISTED = 50;

// A JSON string is a double-quoted string of YAML, but for the two characters YAML does not print at all.
function yamlString(text: string): string {
  return JSON.stringify(text).replace(/[\ufffe\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

// A plain "not ok" stands for a finding that fails the run, so a line without one is ok or says why it does not fail.
function todoOf(line: ResultLine, found: Finding[], unread: number): string {
  if (line.advisory) return `advisory, ${plural(found.length, 'finding')}`;
  const debt = found.filter((finding) => finding.debt).length;
  const warnings = found.length - debt;
  const said = [
    warnings === 0 ? '' : plural(warnings, 'warning'),
    debt === 0 ? '' : `${plural(debt, 'finding')} in debt`,
    unread === 0 ? '' : `${plural(unread, 'file')} not read for uses`,
  ];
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

interface Judged {
  found: Finding[];
  // The files outside the change whose uses no reader reads. They are no debt, since they break nothing.
  unread: number;
}

function linesOfResult(line: ResultLine, number: number, { found, unread }: Judged, shown: Shown): string[] {
  const name = `${number} - ${tapEscaped(line.name)}`;
  const errors = found.filter((finding) => finding.severity === 'error');
  if (errors.length > 0) return [`not ok ${name}`, ...failureLines(errors, shown)];
  if (found.length > 0 || unread > 0) return [`not ok ${name} # TODO ${todoOf(line, found, unread)}`];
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
  const judged = (name: string): Judged => ({ found: byName.get(name) ?? [], unread: name === 'uses-not-read' ? (report.notRead?.files ?? 0) : 0 });
  const crashes = new Map((report.crashes ?? []).map(({ rule, error }) => [rule, error]));
  const results = lines.flatMap((line, at) => {
    const crash = crashes.get(line.name);
    if (crash === undefined) return linesOfResult(line, at + 1, judged(line.name), shown);
    return [`not ok ${at + 1} - ${tapEscaped(line.name)}`, '  ---', `  message: ${yamlString(shown(crash.message))}`, '  ...'];
  });
  const [first] = crashes.values();
  const bail = first === undefined ? [] : [`Bail out! ${tapEscaped(`${first.code}: ${shown(first.message)}`)}`];
  return [TAP_VERSION, `1..${lines.length}`, ...results, ...bail].join('\n') + '\n';
}
