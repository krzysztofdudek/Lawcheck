import { approvalHash, whatMatches } from './records.ts';
import { PATH_KINDS, type Finding, type Report } from './types.ts';

function listed(items: string[]): string {
  return items.length <= 4 ? items.join(', ') : `${items.slice(0, 3).join(', ')} and ${items.length - 3} more`;
}

function commonDir(paths: string[]): string {
  const parts = paths.map((p) => p.split('/').slice(0, -1));
  const first = parts[0] ?? [];
  let n = 0;
  while (n < first.length && parts.every((p) => p[n] === first[n])) n++;
  return first.slice(0, n).join('/') || '.';
}

function groupGlob(paths: string[]): string {
  const dir = commonDir(paths);
  return dir === '.' ? '**' : `${dir}/**`;
}

function groupRefused(refused: Finding[]): Finding[][] {
  const groups = new Map<string, Finding[]>();
  const out: Finding[][] = [];
  for (const f of refused) {
    if (!PATH_KINDS.has(f.kind)) { out.push([f]); continue; }
    const key = `${f.kind}\0${f.why.join('\0')}`;
    const group = groups.get(key);
    if (group) group.push(f);
    else { const g = [f]; groups.set(key, g); out.push(g); }
  }
  return out;
}

function clearedLines(cleared: Finding[]): string[] {
  const out: string[] = [];
  const byRecord = new Map<string, Finding[]>();
  for (const f of cleared) byRecord.set(f.record!.raw, [...(byRecord.get(f.record!.raw) ?? []), f]);
  for (const [raw, list] of byRecord) {
    const first = list[0]!;
    out.push(`weaker   ${first.kind}  ${list.length === 1 ? first.subject : `${list.length} paths: ${listed(list.map((f) => f.subject))}`}`, `record   ${raw.trim()}`, '');
  }
  return out;
}

function groupNeeds(report: Report, group: Finding[]): string | undefined {
  const f = group[0]!;
  if (group.length === 1) return f.needs;
  const folder = groupGlob(group.map((g) => g.subject));
  return f.needs?.replace(` ${f.subject.replace(/\|/g, '\\|')} `, ` ${folder} `).replace(/approves [0-9a-f]{16}/, `approves ${approvalHash(report.findings.filter((x) => x.kind === f.kind && whatMatches(folder, x.subject, f.kind)))}`);
}

function refusedLines(report: Report, group: Finding[]): string[] {
  const f = group[0]!;
  const out: string[] = [];
  if (group.length === 1) out.push(`REFUSED  ${f.kind}  ${f.subject}`, `where    ${f.where}`, `what     ${f.detail}`);
  else out.push(`REFUSED  ${f.kind}  ${group.length} paths under ${commonDir(group.map((g) => g.subject))}`, `where    ${listed(group.map((g) => g.where))}`, `what     ${[...new Set(group.map((g) => g.detail))].join('; ')}`);
  for (const why of f.why) if (why !== f.detail) out.push(`why      ${why}`);
  const needs = groupNeeds(report, group);
  if (needs) out.push(f.needsBase ? 'needs    the owner\'s row in tests/weakenings.md on the base, landed there first in a change of its own:' : 'needs    a row added to tests/weakenings.md in this change:', `         ${needs}`, `anchor   ${f.anchors}`);
  else out.push('needs    nothing passes it: undo it');
  out.push('');
  return out;
}

function verdictLine(report: Report, refused: number, cleared: number): string {
  const short = (s: string): string => s.slice(0, 7);
  const range = `${short(report.mergeBase)}..${short(report.head)}, judged by the guard of ${short(report.base)}`;
  return report.passed
    ? `suite guard: PASS  ${cleared === 0 ? 'no weakening' : `${cleared} weakening${cleared === 1 ? '' : 's'}, each with its record`} (${range})`
    : `suite guard: FAIL  ${refused} weakening${refused === 1 ? '' : 's'} without a valid record (${range})`;
}

export function render(report: Report): string {
  const refused = report.findings.filter((f) => !f.cleared);
  const cleared = report.findings.filter((f) => f.cleared);
  const out: string[] = [...clearedLines(cleared)];
  for (const group of groupRefused(refused)) out.push(...refusedLines(report, group));
  for (const r of report.records) if (!r.matched && r.valid) out.push(`record   ${r.record.raw.trim()}`, `         (the guard found no weakening of this kind and subject; the record stands for one it cannot see)`, '');
  for (const note of report.notes) out.push(`note     ${note}`);
  if (report.notes.length) out.push('');
  out.push(verdictLine(report, refused.length, cleared.length));
  return `${out.join('\n')}\n`;
}
