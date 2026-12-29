import { blocking, fixNext } from '../core/judgement/next.js';
import { scopeOf } from '../core/report/shapes.js';
import type { ErrorItem, Finding, Next, Report, Unresolved } from '../core/report/shapes.js';
import { plain } from '../core/text/escapes.js';
import { digits, plural } from '../core/text/numbers.js';
import { errorHead, renderErrors } from './errors.js';
import { nextOfErrors } from './next.js';
import { documentOf, shownPlace, shownWith } from './safe.js';
import type { Printing, Shown } from './safe.js';

interface Counts {
  // The errors of the change, and those outside it, which block only under --strict. Those about the whole project count here too.
  errors: number;
  inDebt: number;
  warnings: number;
  waivers: number;
  debtWaivers: number;
  unresolved: number;
  debtUnresolved: number;
}

const NONE_LEFT: NonNullable<Report['notRead']> = { files: 0, findings: [] };

function countsOf(report: Report): Counts {
  const errors = report.findings.filter((f) => f.severity === 'error').length;
  const waivers = report.waivers.filter((w) => !w.debt).length;
  const all = report.unresolved ?? [];
  const unresolved = all.filter((u) => !u.debt).length;
  return {
    errors,
    inDebt: blocking(report).length - errors,
    warnings: report.findings.filter((f) => f.severity === 'warning').length,
    waivers,
    debtWaivers: report.waivers.length - waivers,
    unresolved,
    debtUnresolved: all.length - unresolved,
  };
}

function findingDocument(f: Finding): Record<string, unknown> {
  return {
    code: f.code,
    rule: f.rule,
    severity: f.severity,
    blocking: f.severity === 'error',
    debt: f.debt,
    scope: scopeOf(f),
    file: f.file,
    ...(f.line === undefined ? {} : { line: f.line }),
    type: f.type,
    message: f.message,
    amount: f.amount ?? null,
    before: f.before ?? null,
    why: f.why,
  };
}

function unresolvedDocument(u: Unresolved): Unresolved {
  return { file: u.file, line: u.line, what: u.what, answer: u.answer, reason: u.reason, candidates: u.candidates, debt: u.debt };
}

function reportDocument(report: Report, { errors, warnings, waivers, unresolved }: Counts, next: Next | null): string {
  const { lawChanges = [], notRead = NONE_LEFT, reviews = { missing: 0, calls_made: 0, passes_recorded: 0 } } = report;
  return documentOf({
    schema: 'lawcheck-check/0',
    result: blocking(report).length > 0 ? 'fail' : 'pass',
    scope: {
      mode: report.mode,
      base: report.base,
      files: report.changed,
      law_changed: report.lawChanged ?? false,
      law: report.law ?? null,
      ...(lawChanges.length > 0 ? { law_changes: lawChanges } : {}),
    },
    summary: { errors, warnings, debt: report.debt.length, not_read: notRead.files, waivers, unresolved },
    findings: [...report.findings, ...report.debt, ...notRead.findings].map(findingDocument),
    waivers: report.waivers.map(waiverDocument),
    unresolved: (report.unresolved ?? []).map(unresolvedDocument),
    reviews: { missing: reviews.missing, calls_made: reviews.calls_made, passes_recorded: reviews.passes_recorded },
    next: next === null ? null : { command: next.command, text: next.text },
  });
}

function waiverDocument({ file, line, rule, debt, waived, reason, added }: Report['waivers'][number]): object {
  return { file, line, rule, debt, waived, reason, added };
}

function part(count: number, word: string): string {
  return count === 0 ? '' : `, ${plural(count, word)}`;
}

function scopeText({ mode, base, changed }: Report, shown: Shown): string {
  if (mode === 'paths') return plural(changed, 'named file');
  if (base === null) return `${plural(changed, 'file')} (no base: every file counts as changed)`;
  return `${plural(changed, 'changed file')} (against ${shown(base)})`;
}

// Said apart, because the change may have nothing to do with it.
function projectPart({ findings }: Report): string {
  const ofProject = findings.filter(({ project }) => project !== undefined);
  if (ofProject.length === 0) return '';
  const errors = ofProject.filter(({ severity }) => severity === 'error').length;
  const said = [part(errors, 'error'), part(ofProject.length - errors, 'warning')].join('').slice(2);
  return `, ${said} about the whole project`;
}

function headline(report: Report, counts: Counts, shown: Shown): string {
  const verdict = blocking(report).length > 0 ? 'FAIL' : 'PASS';
  const inDebt = report.mode === 'change' ? part(report.debt.length, 'finding') : part(counts.inDebt, 'error');
  const debt = inDebt === '' ? '' : `${inDebt} in debt`;
  const calls = part(report.reviews?.calls_made ?? 0, 'reviewer call');
  const ofProject = projectPart(report);
  const own = report.findings.filter(({ project }) => project === undefined);
  const errors = own.filter(({ severity }) => severity === 'error').length;
  if (report.mode !== 'paths' && report.base !== null && report.changed === 0) {
    return `lawcheck: ${verdict}  nothing changed against ${shown(report.base)}${ofProject}${debt}${calls}`;
  }
  const found = `${part(errors, 'error')}${part(own.length - errors, 'warning')}`.slice(2);
  const scope = `${found === '' ? '' : `${found} in `}${scopeText(report, shown)}`;
  return `lawcheck: ${verdict}  ${scope}${ofProject}${debt}${part(counts.waivers, 'waiver')}${part(counts.unresolved, 'unresolved use')}${calls}`;
}

function debtHeading({ debt, notRead = NONE_LEFT }: Report, { debtWaivers, debtUnresolved }: Counts): string {
  const files = new Set(debt.map((f) => f.file)).size;
  const heading = debt.length === 0 ? 'none' : `${plural(debt.length, 'finding')} in ${plural(files, 'file')}`;
  return `debt (not from this change): ${heading}${part(debtWaivers, 'waiver')}${part(debtUnresolved, 'unresolved use')}${notRead.files === 0 ? '' : `${part(notRead.files, 'file')} not read for uses`}`;
}

// The why of a code follows its first finding alone, in the change or in the debt, so seen goes through both lists.
function findingLines(findings: Finding[], seen: Set<string>, shown: Shown): string[] {
  return findings.flatMap(({ file, line, severity, code, message, before, why }) => {
    const rose = before === undefined ? '' : `; ${digits(before)} before this change`;
    const found = `${shownPlace(file, line, shown)}  ${severity}[${code}]  ${shown(message)}${rose}`;
    if (seen.has(code)) return [found];
    seen.add(code);
    return [found, `  why:  ${why}`];
  });
}

// Every error is printed, and first; warnings fill what is left of the limit.
function withinLimit(findings: Finding[], room: number): Finding[] {
  const errors = findings.filter(({ severity }) => severity === 'error');
  const warnings = findings.filter(({ severity }) => severity !== 'error');
  return [...errors, ...warnings.slice(0, Math.max(0, room - errors.length))];
}

function reportText(report: Report, counts: Counts, next: Next | null, shown: Shown): string {
  const { findings, notRead = NONE_LEFT } = report;
  const debt = [...report.debt, ...notRead.findings];
  const lines = [headline(report, counts, shown)];
  if (report.note) lines.push(report.note);
  const limit = 50;
  const own = withinLimit(findings, limit);
  const old = report.mode === 'full' ? withinLimit(debt, limit - own.length) : [];
  const cut = findings.length - own.length + (report.mode === 'full' ? debt.length - old.length : 0);
  const more = `... ${plural(cut, 'more warning')} (--json lists all)`;
  const cutOwn = findings.length > own.length;
  const seen = new Set<string>();
  if (own.length > 0) lines.push('', ...findingLines(own, seen, shown));
  if (cutOwn) lines.push(more);
  if (report.mode === 'full') {
    lines.push('', debtHeading(report, counts), ...findingLines(old, seen, shown));
    if (!cutOwn && cut > 0) lines.push(more);
  }
  if (next !== null) lines.push('', `next: ${plain(next.text)}`);
  return lines.join('\n') + '\n';
}

function renderCrashed(report: Report, errors: ErrorItem[], { json, hide }: Printing): string {
  const { notRead = NONE_LEFT } = report;
  if (json) {
    const others = [...report.findings, ...report.debt, ...notRead.findings].map(findingDocument);
    return renderErrors(errors, { json, hide, command: 'check', others });
  }
  const shown = shownWith(hide);
  // With nothing from the other rules to show, the run says what a run that ends at an error says.
  const said = [report.findings, report.debt, notRead.findings, report.waivers, report.unresolved ?? []];
  if (said.every((list) => list.length === 0)) return renderErrors(errors, { json, hide, command: 'check' });
  const next = { command: null, text: nextOfErrors(errors, 'check', hide) };
  const rest = reportText(report, countsOf(report), next, shown).replace(/^lawcheck: (PASS|FAIL) {2}/, 'the other rules: ');
  return [...errorHead(errors, shown), '', rest].join('\n');
}

export function renderReport(report: Report, { json, hide }: Printing): string {
  const [first] = blocking(report);
  if (report.crashes !== undefined) return renderCrashed(report, report.crashes.map(({ error }) => error), { json, hide });
  const next = report.next !== undefined ? report.next : first === undefined ? null : { command: null, text: fixNext(first, hide) };
  const counts = countsOf(report);
  return json ? reportDocument(report, counts, next) : reportText(report, counts, next, shownWith(hide));
}
