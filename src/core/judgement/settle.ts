import type { Finding, Report } from '../report/shapes.js';
import { sortFindings } from '../report/sorting.js';
import { writtenAmount } from '../text/numbers.js';
import { compareFindings } from './old-findings.js';
import type { Comparable } from './old-findings.js';

// Why the old text of a file, or what one rule says of it, cannot be compared.
export type Why = 'reads' | 'crashed' | 'slow' | 'broken' | 'unread' | 'large' | 'converted' | 'missing' | 'many';

export interface Uncompared {
  // Null when it holds for everything found in the file.
  rule: string | null;
  // The path the file has now.
  file: string;
  why: Why;
}

// What the texts of the base held, under the paths the files have now.
export interface OldFound {
  findings: Finding[];
  newLines: Map<string, Set<number>>;
  uncompared: Uncompared[];
  // The rules that can read the work tree, whose answers on an old text are no answers about the base.
  reading: Set<string>;
}

export const FORBIDDEN = 'forbidden-use';
export const UNTYPED = 'untyped-file';
const OF_TEXT = ['waiver-unknown-rule', 'waiver-without-reason'];

// What must judge the old text before a finding can be called old: a script rule, forbidden-use, untyped-file, or null where the text alone tells. Undefined is a finding that is never compared.
export type WhoFound = (finding: Finding) => string | null | undefined;

export function whoFound(report: Report, scripts: ReadonlySet<string>): WhoFound {
  const waived = new Map(report.waivers.map(({ file, line, rule }) => [`${line} ${file}`, rule]));
  const known = (rule: string | undefined) => (rule !== undefined && (scripts.has(rule) || rule === FORBIDDEN) ? rule : null);
  return ({ code, rule, file, line }) => {
    if (rule !== null) return code === rule && scripts.has(rule) ? rule : undefined;
    if (code === FORBIDDEN || code === UNTYPED) return code;
    if (code === 'waiver-unused') return known(waived.get(`${line} ${file}`));
    return OF_TEXT.includes(code) ? null : undefined;
  };
}

// For each file of the change, what found something in it.
export function toAsk(report: Report, asked: WhoFound, reading: ReadonlySet<string>): Map<string, Set<string | null>> {
  const files = new Map<string, Set<string | null>>();
  for (const finding of report.findings) {
    const by = asked(finding);
    if (by === undefined || (by !== null && reading.has(by))) continue;
    files.set(finding.file, (files.get(finding.file) ?? new Set()).add(by));
  }
  return files;
}

function comparableOf({ file, code, line, message, said, amount }: Finding): Comparable {
  const at = line === undefined ? {} : { line };
  return { file, rule: code, message: said ?? message, ...at, ...(amount === undefined ? {} : { amount: writtenAmount(amount) }) };
}

const placeKey = (rule: string | null, file: string): string => JSON.stringify([rule, file]);

interface Settling {
  asked: WhoFound;
  strict: boolean;
}

// Moves each finding of the change that the base held already to the debt, and gives back why the others that could not be compared count as new.
export function settleChange(report: Report, old: OldFound, { asked, strict }: Settling): Uncompared[] {
  const reasons = new Map(old.uncompared.map((one) => [placeKey(one.rule, one.file), one]));
  const reasonFor = (by: string | null, file: string): Uncompared | undefined => {
    if (by !== null && old.reading.has(by)) return { rule: by, file, why: 'reads' };
    return reasons.get(placeKey(null, file)) ?? reasons.get(placeKey(by, file));
  };
  const uncompared = new Set<Uncompared>();
  const now: { finding: Finding; comparable: Comparable }[] = [];
  const left: Finding[] = [];
  for (const finding of report.findings) {
    const by = asked(finding);
    const reason = by === undefined ? undefined : reasonFor(by, finding.file);
    if (by !== undefined && reason === undefined) {
      now.push({ finding, comparable: comparableOf(finding) });
      continue;
    }
    left.push(finding);
    // A rule that reads files is named only where that makes a run fail, since it is so in each run.
    if (reason !== undefined && (reason.why !== 'reads' || finding.severity === 'error')) uncompared.add(reason);
  }
  const compared = compareFindings(now.map(({ comparable }) => comparable), old.findings.map(comparableOf), old.newLines);
  const debt = [...report.debt];
  now.forEach(({ finding }, at) => {
    const { old: isOld, before } = compared[at] ?? { old: false, before: null };
    if (isOld) debt.push({ ...finding, debt: true, severity: strict ? finding.severity : 'warning' });
    else left.push(before === null || finding.amount === undefined ? finding : { ...finding, before });
  });
  report.findings = sortFindings(left);
  report.debt = sortFindings(debt);
  return [...uncompared];
}
