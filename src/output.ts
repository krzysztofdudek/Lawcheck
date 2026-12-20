import { hide } from './keys.js';
import { WHY, entryOf, fixPlace, isCode, placeOf } from './core/report/codes.js';
import type { ErrorItem, Finding, Next, Report, WaiverEntry } from './core/report/shapes.js';
import { sortErrors } from './core/report/sorting.js';
import { plain } from './core/text/escapes.js';
import { plural } from './core/text/numbers.js';

export function forCommand(text: string, command: string): string {
  if (command === 'check') return text;
  const at = text.indexOf('then run lawcheck check');
  return at < 0 ? text : `${text.slice(0, at)}then run lawcheck ${command} again`;
}

function nextFor(error: ErrorItem, command: string | null): string {
  const file = error.file === null ? null : hide(error.file);
  return forCommand(error.next ?? entryOf(error.code).next({ file, message: error.message, command }), command ?? 'check');
}

export function shown(text: string): string {
  return plain(hide(text));
}

function shownPlace(file: string, line: number | null | undefined): string {
  return line === null || line === undefined ? shown(file) : `${shown(file)}:${line}`;
}

// The command a next line asks to run first, or null when its first step is no command, such as installing Node or passing a base: one its error names, else a line that is a Lawcheck command, or one whose only step is the command after its colon.
export function commandIn(text: string, given?: string): string | null {
  if (given !== undefined) return given;
  if (text.startsWith('lawcheck ')) return text.split('  (')[0]!;
  const after = /^run lawcheck [a-z]* ?as its usage line says: (lawcheck [^,;()]+)$/.exec(text);
  return after === null ? null : after[1]!.trim();
}

export function nextOfErrors(input: ErrorItem[], command: string | null = 'check'): string {
  return nextFor(sortErrors(input)[0]!, command);
}

export function errorLines(errors: ErrorItem[], limit = Infinity): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  let printed = 0;
  for (const error of errors) {
    if (printed === limit) break;
    printed++;
    const place = placeOf(error.file, error.line);
    lines.push(`${place === null ? '' : shownPlace(error.file!, error.line) + '  '}error[${error.code}]  ${shown(error.message)}`);
    if (!seen.has(error.code)) {
      seen.add(error.code);
      lines.push(`  why:  ${WHY[error.code]}`);
    }
  }
  if (errors.length > printed) lines.push(`... and ${plural(errors.length - printed, 'more error')} (lawcheck check lists all)`);
  return lines;
}

export function renderErrors(input: ErrorItem[], json: boolean, command: string | null = 'check', limit = Infinity, calls = 0): string {
  const errors = sortErrors(input);
  const next = nextFor(errors[0]!, command);
  if (json) {
    const document = {
      schema: 'lawcheck-error/1',
      errors: errors.map((e) => ({ code: e.code, file: e.file, line: e.line, message: e.message, why: WHY[e.code] })),
      ...(calls === 0 ? {} : { calls_made: calls }),
      next: { command: commandIn(next, errors[0]!.command), text: next },
    };
    return JSON.stringify(document, null, 2) + '\n';
  }
  const refused = errors.find((e) => e.code === 'unsupported-environment');
  const lines = [`lawcheck: ERROR  ${refused === undefined ? plural(errors.length, 'error') + (calls === 0 ? '' : `, ${plural(calls, 'reviewer call')}`) : shown(refused.message)}`, '', ...errorLines(errors, limit)];
  lines.push('', `next: ${plain(next)}`);
  return lines.join('\n') + '\n';
}

function waiverPart(count: number): string {
  return count === 0 ? '' : `, ${plural(count, 'waiver')}`;
}

function unresolvedPart(count: number): string {
  return count === 0 ? '' : `, ${plural(count, 'unresolved use')}`;
}

const ADDED_SHOWN = 5;

export function addedWaiversLine(waivers: WaiverEntry[]): string | null {
  const added = waivers.filter((w) => w.added === true);
  if (added.length === 0) return null;
  const items = added.slice(0, ADDED_SHOWN).map((w) => `${w.rule} at ${shown(w.file)}:${w.line}`);
  const rest = added.length - ADDED_SHOWN;
  return `note: this change adds ${plural(added.length, 'waiver')}: ${items.join('; ')}${rest > 0 ? `; and ${rest} more` : ''}`;
}

export function blocking(report: Report): Finding[] {
  return [...report.findings, ...report.debt].filter((f) => f.severity === 'error');
}

export function firstError(report: Report): Finding | undefined {
  return blocking(report)[0];
}

export function fixNext({ code, file, line, message }: Finding): string {
  const found = { file: hide(file), line, message, command: 'check' };
  return isCode(code) ? entryOf(code).next(found) : fixPlace(found);
}

export function renderReport(report: Report, json: boolean): string {
  const errors = blocking(report).length;
  const changeErrors = report.findings.filter((f) => f.severity === 'error').length;
  const debtErrors = errors - changeErrors;
  const debtPart = debtErrors === 0 ? '' : `, ${plural(debtErrors, 'error')} in debt`;
  const warnings = report.findings.filter((f) => f.severity === 'warning').length;
  const failing = errors > 0;
  const first = firstError(report);
  const nextOf: Next | null =
    report.next !== undefined ? report.next : first ? { command: null, text: fixNext(first) } : null;
  const next = nextOf === null ? null : nextOf.text;
  const reviews = report.reviews ?? { missing: 0, calls_made: 0, passes_recorded: 0 };
  const calls = reviews.calls_made === 0 ? '' : `, ${plural(reviews.calls_made, 'reviewer call')}`;
  const changeWaivers = report.waivers.filter((w) => !w.debt).length;
  const debtWaivers = report.waivers.length - changeWaivers;
  const unresolved = report.unresolved ?? [];
  const changeUnresolved = unresolved.filter((u) => !u.debt).length;
  const debtUnresolved = unresolved.length - changeUnresolved;

  if (json) {
    const shape = (f: Finding) => {
      const out: Record<string, unknown> = {
        code: f.code,
        rule: f.rule,
        severity: f.severity,
        blocking: f.severity === 'error',
        debt: f.debt,
        file: f.file,
      };
      if (f.line !== undefined) out.line = f.line;
      out.type = f.type;
      out.message = f.message;
      out.why = f.why;
      return out;
    };
    const document = {
      schema: 'lawcheck-check/0',
      result: failing ? 'fail' : 'pass',
      scope: {
        mode: report.mode,
        base: report.base,
        files: report.changed,
        law_changed: report.lawChanged ?? false,
        ...(report.lawChanges !== undefined && report.lawChanges.length > 0 ? { law_changes: report.lawChanges } : {}),
      },
      summary: { errors: changeErrors, warnings, debt: report.debt.length, waivers: changeWaivers, unresolved: changeUnresolved },
      findings: [...report.findings, ...report.debt].map(shape),
      waivers: report.waivers.map((w) => ({ file: w.file, line: w.line, rule: w.rule, debt: w.debt, waived: w.waived, reason: w.reason, added: w.added })),
      unresolved: unresolved.map((u) => ({ file: u.file, line: u.line, what: u.what, answer: u.answer, reason: u.reason, candidates: u.candidates, debt: u.debt })),
      reviews: { missing: reviews.missing, calls_made: reviews.calls_made, passes_recorded: reviews.passes_recorded },
      next: nextOf === null ? null : { command: nextOf.command, text: nextOf.text },
    };
    return JSON.stringify(document, null, 2) + '\n';
  }

  const verdict = failing ? 'FAIL' : 'PASS';
  const lines: string[] = [];
  if (report.mode !== 'paths' && report.base !== null && report.changed === 0) {
    lines.push(`lawcheck: ${verdict}  nothing changed against ${shown(report.base)}${debtPart}${calls}`);
  } else {
    const counts = [changeErrors > 0 ? plural(changeErrors, 'error') : '', warnings > 0 ? plural(warnings, 'warning') : '']
      .filter(Boolean)
      .join(', ');
    const scope =
      report.mode === 'paths'
        ? plural(report.changed, 'named file')
        : report.base === null
        ? `${plural(report.changed, 'file')} (no base: every file counts as changed)`
        : `${plural(report.changed, 'changed file')} (against ${shown(report.base)})`;
    lines.push(`lawcheck: ${verdict}  ${counts === '' ? '' : counts + ' in '}${scope}${debtPart}${waiverPart(changeWaivers)}${unresolvedPart(changeUnresolved)}${calls}`);
  }
  if (report.note) lines.push(report.note);

  const limit = 50;
  const total = report.findings.length + report.debt.length;
  const more = `... ${plural(total - limit, 'more finding')} (--json lists all)`;
  const seen = new Set<string>();
  let printed = 0;
  const print = (finding: Finding) => {
    lines.push(`${shownPlace(finding.file, finding.line)}  ${finding.severity}[${finding.code}]  ${shown(finding.message)}`);
    printed++;
    if (!seen.has(finding.code)) {
      seen.add(finding.code);
      lines.push(`  why:  ${finding.why}`);
    }
  };

  if (report.findings.length > 0) {
    lines.push('');
    for (const finding of report.findings) if (printed < limit) print(finding);
    if (report.findings.length > limit) lines.push(more);
  }
  if (report.mode === 'full') {
    lines.push('');
    const files = new Set(report.debt.map((f) => f.file)).size;
    const heading = report.debt.length === 0 ? 'none' : `${plural(report.debt.length, 'finding')} in ${plural(files, 'file')}`;
    lines.push(`debt (outside this change): ${heading}${waiverPart(debtWaivers)}${unresolvedPart(debtUnresolved)}`);
    for (const finding of report.debt) if (printed < limit) print(finding);
    if (report.findings.length <= limit && total > limit) lines.push(more);
  }
  if (next !== null) lines.push('', `next: ${plain(next)}`);
  return lines.join('\n') + '\n';
}
