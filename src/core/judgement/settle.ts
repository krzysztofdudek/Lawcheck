import type { Reads } from '../rule-answers/shapes.js';
import type { Finding, Report } from '../report/shapes.js';
import { sortFindings } from '../report/sorting.js';
import { writtenAmount } from '../text/numbers.js';
import { compareFindings } from './old-findings.js';
import type { Comparable } from './old-findings.js';

// Why the old text of a file, or what one rule says of it, cannot be compared.
export type Why = 'reads' | 'law' | 'crashed' | 'slow' | 'broken' | 'unread' | 'large' | 'converted' | 'missing' | 'many';

export interface Uncompared {
  // Null when it holds for everything found in the file.
  rule: string | null;
  // The path the file has now.
  file: string;
  why: Why;
  // For a rule that can read files: how it does.
  reads?: Reads;
}

// What the texts of the base held, under the paths the files have now.
export interface OldFound {
  findings: Finding[];
  newLines: Map<string, Set<number>>;
  uncompared: Uncompared[];
}

export const FORBIDDEN = 'forbidden-use';
export const UNTYPED = 'untyped-file';
const OF_TEXT = ['waiver-unknown-rule', 'waiver-without-reason'];

// What must judge the old text before a finding can be called old: a script rule, forbidden-use, untyped-file, or null where the text alone tells. Undefined is a finding that is never compared.
export type WhoFound = (finding: Finding) => string | null | undefined;

// scripts are the script rules that judge files. What a rule about the whole project finds is never debt, and its waivers say nothing without it.
export function whoFound(report: Report, scripts: ReadonlySet<string>, ofProject: ReadonlySet<string> = new Set()): WhoFound {
  const waived = new Map(report.waivers.map(({ file, line, rule }) => [`${line} ${file}`, rule]));
  const known = (rule: string | undefined) => (rule !== undefined && (scripts.has(rule) || rule === FORBIDDEN) ? rule : null);
  return ({ code, rule, file, line }) => {
    if (rule !== null) return code === rule && scripts.has(rule) ? rule : undefined;
    if (code === FORBIDDEN || code === UNTYPED) return code;
    if (code === 'waiver-unused' && ofProject.has(waived.get(`${line} ${file}`) ?? '')) return undefined;
    if (code === 'waiver-unused') return known(waived.get(`${line} ${file}`));
    return OF_TEXT.includes(code) ? null : undefined;
  };
}

// For each file of the change, what found something in it.
export function toAsk(report: Report, asked: WhoFound): Map<string, Set<string | null>> {
  const files = new Map<string, Set<string | null>>();
  for (const finding of report.findings) {
    const by = asked(finding);
    if (by === undefined) continue;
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

const NUMBER = /\d+(?:[.,]\d+)*/g;

// A message with each number left out, or null for one without a number.
function apartFromNumbers({ rule, message, amount }: Comparable): string | null {
  const plain = message.replace(NUMBER, '#');
  return amount !== undefined || plain === message ? null : `${rule} ${plain}`;
}

// The rules of which a new finding says what an old one did but for its numbers, where today no finding holds that old message any more. Such a number may have fallen, which only an amount can tell.
function writtenNumbers(fresh: Finding[], now: Comparable[], before: Comparable[]): string[] {
  const place = ({ file, rule }: Comparable, message: string) => JSON.stringify([file, rule, message]);
  const held = new Map<string, number>();
  for (const one of now) held.set(place(one, one.message), (held.get(place(one, one.message)) ?? 0) + 1);
  const gone = new Set<string>();
  for (const one of before) {
    const left = held.get(place(one, one.message)) ?? 0;
    const plain = apartFromNumbers(one);
    if (left > 0) held.set(place(one, one.message), left - 1);
    else if (plain !== null) gone.add(place(one, plain));
  }
  const rules = fresh.filter(({ rule }) => rule !== null).map(comparableOf).filter((one) => {
    const plain = apartFromNumbers(one);
    return plain !== null && gone.has(place(one, plain));
  });
  return [...new Set(rules.map(({ rule }) => rule))].sort();
}

export interface Settled {
  uncompared: Uncompared[];
  // The rules that write into the message a number they could give as amount.
  numbers: string[];
}

// Moves each finding of the change that the base held already to the debt, and gives back why the others that could not be compared count as new.
export function settleChange(report: Report, old: OldFound, { asked, strict }: Settling): Settled {
  const reasons = new Map(old.uncompared.map((one) => [placeKey(one.rule, one.file), one]));
  const reasonFor = (by: string | null, file: string) => reasons.get(placeKey(null, file)) ?? reasons.get(placeKey(by, file));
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
  const today = now.map(({ comparable }) => comparable);
  const before = old.findings.map(comparableOf);
  const compared = compareFindings(today, before, old.newLines);
  const fresh: Finding[] = [];
  const debt = [...report.debt];
  now.forEach(({ finding }, at) => {
    const { old: isOld, before: smaller } = compared[at] ?? { old: false, before: null };
    if (isOld) debt.push({ ...finding, debt: true, severity: strict ? finding.severity : 'warning' });
    else fresh.push(smaller === null || finding.amount === undefined ? finding : { ...finding, before: smaller });
  });
  report.findings = sortFindings([...left, ...fresh]);
  report.debt = sortFindings(debt);
  return { uncompared: [...uncompared], numbers: writtenNumbers(fresh, today, before) };
}
