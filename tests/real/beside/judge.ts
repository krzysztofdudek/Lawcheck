import { BESIDE_RED_RATIO } from '../../numbers.ts';
import type { Measured } from './measure.ts';

// A finding or an unresolved use as one line, so that two answers are compared as two lists of lines.
export interface Answer {
  lines: string[];
  // How many of the lines are findings.
  findings: number;
  // Why the answer does not count.
  error: string | null;
}

export interface Allowed {
  repository: string;
  // debt: an error of the released version that the candidate gives as debt, in the same words at the same line.
  change: 'new' | 'gone' | 'debt';
  // A regular expression over the line of the finding.
  finding: string;
  // The line of CHANGELOG.md that tells the user of the difference, word for word.
  changelog: string;
}

export interface Row {
  what: string;
  old: string;
  candidate: string;
  times: number | null;
  verdict: 'ok' | 'note' | 'RED' | '';
}

export interface Judged {
  rows: Row[];
  problems: string[];
  notes: string[];
}

export interface Sides {
  old: Measured[];
  candidate: Measured[];
}

// Below this a process is git or a Node that does little, and twice as much of it is nothing a person can feel.
const FELT_BYTES = 128 * 1024 * 1024;
// A program this small, a git, can end between two looks at its memory, so its row would say nothing.
const SEEN_BYTES = 32 * 1024 * 1024;
// Below this the start of Node itself is most of the time.
const FELT_MS = 100;
// What two runs of one build differ by on a busy machine, so a smaller difference says nothing.
const NOISE = 1.25;

// The programs of a run by the file Node runs, as a person knows them.
const KINDS: Record<string, string> = { bin: 'Lawcheck itself', runner: 'one rule runner', guard: 'the guard', git: 'one git' };

export const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024).toLocaleString('en')} MB`;
export const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;

function lineOf(finding: Record<string, unknown>): string {
  const place = finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
  return `${place}  ${finding.debt === true ? 'debt ' : ''}${finding.severity}[${finding.code}]  ${finding.type}  ${finding.message}`;
}

function unresolvedLine(use: Record<string, unknown>): string {
  return `${use.file}:${use.line}  unresolved ${use.answer} ${use.reason}  ${use.what}  ${JSON.stringify(use.candidates)}`;
}

export function answerOf({ stdout, late, code }: Measured): Answer {
  const none = { lines: [], findings: 0 };
  if (late) return { ...none, error: 'it did not end in the time it had' };
  let document: { schema?: string; findings: Record<string, unknown>[]; unresolved: Record<string, unknown>[]; errors?: { code: string; message: string }[] };
  try {
    document = JSON.parse(stdout);
  } catch {
    return { ...none, error: `it ended with ${code} and its ${stdout.length} characters are no whole JSON document` };
  }
  if (document.schema !== 'lawcheck-check/0') {
    const [first] = document.errors ?? [];
    return { ...none, error: first === undefined ? `it printed ${document.schema}` : `${first.code}: ${first.message}` };
  }
  const { findings, unresolved } = document;
  const owed = findings.some(({ blocking }) => blocking === true) ? 1 : 0;
  if (code !== owed) return { ...none, error: `it ended with exit ${code}, and its findings call for exit ${owed}` };
  return { lines: [...findings.map(lineOf), ...unresolved.map(unresolvedLine)], findings: findings.length, error: null };
}

// The lines of one list that the other lacks. A line that stands twice counts twice.
function missingFrom(list: string[], other: string[]): string[] {
  const left = new Map<string, number>();
  for (const line of other) left.set(line, (left.get(line) ?? 0) + 1);
  return list.filter((line) => {
    const count = left.get(line) ?? 0;
    left.set(line, count - 1);
    return count <= 0;
  });
}

type Change = { change: 'new' | 'gone'; line: string };

const asDebt = (line: string) => line.replace('  error[', '  debt warning[');

// The changes that no entry allows. An entry for debt takes an error away only together with the debt it became, so an error that is lost stays a change, and so does one with other words.
function refusedOf(changes: Change[], allowed: Allowed[]): Change[] {
  const isNamed = (kind: Allowed['change'], line: string) => allowed.some(({ change, finding }) => change === kind && new RegExp(finding).test(line));
  const left = [...changes];
  for (const one of changes) {
    if (one.change !== 'gone' || asDebt(one.line) === one.line || !isNamed('debt', one.line)) continue;
    const at = left.findIndex(({ change, line }) => change === 'new' && line === asDebt(one.line));
    if (at === -1) continue;
    left.splice(at, 1);
    left.splice(left.indexOf(one), 1);
  }
  return left.filter(({ change, line }) => !isNamed(change, line));
}

const some = (lines: string[]) => `${lines.slice(0, 3).join(' | ')}${lines.length > 3 ? ` | and ${lines.length - 3} more` : ''}`;

export function sameEachTime(name: string, runs: Measured[]): string[] {
  const errors = runs.flatMap((run, at) => {
    const { error } = answerOf(run);
    return error === null ? [] : [`${name}, run ${at + 1}: ${error}`];
  });
  if (errors.length > 0) return errors;
  const [first, ...others] = runs;
  const differs = others.findIndex((run) => run.stdout !== first!.stdout || run.code !== first!.code);
  return differs === -1 ? [] : [`${name}: run ${differs + 2} answers differently from run 1`];
}

export function sameFindings({ old, candidate }: Sides, allowed: Allowed[]): { problems: string[]; notes: string[]; row: Row } {
  const [before, after] = [answerOf(old[0]!), answerOf(candidate[0]!)];
  const row: Row = { what: 'findings, unresolved uses', old: before.lines.length.toLocaleString('en'), candidate: after.lines.length.toLocaleString('en'), times: null, verdict: 'ok' };
  if (before.error !== null || after.error !== null) return { problems: [], notes: [], row: { ...row, verdict: 'RED' } };
  const changes: Change[] = [
    ...missingFrom(before.lines, after.lines).map((line) => ({ change: 'gone' as const, line })),
    ...missingFrom(after.lines, before.lines).map((line) => ({ change: 'new' as const, line })),
  ];
  const refused = refusedOf(changes, allowed);
  const problems = ['gone', 'new'].flatMap((kind) => {
    const lines = refused.filter(({ change }) => change === kind).map(({ line }) => line);
    return lines.length === 0 ? [] : [`the candidate ${kind === 'gone' ? 'loses' : 'adds'} ${lines.length} findings that the changelog does not name: ${some(lines)}`];
  });
  // Two builds that judge no file agree on everything.
  if (before.findings === 0) problems.push('the old version finds nothing, so the law does not reach the code and the two answers prove nothing');
  const passed = changes.length - refused.length;
  const notes = passed === 0 ? [] : [`${passed} findings differ as the changelog says`];
  return { problems, notes, row: { ...row, verdict: problems.length > 0 ? 'RED' : passed > 0 ? 'note' : 'ok' } };
}

interface Weighed {
  what: string;
  old: number;
  candidate: number;
  shown: (value: number) => string;
  // The least value of the candidate that a person can feel.
  felt: number;
  // The ratio from which a difference is worth a note.
  noted: number;
}

function weigh({ what, old, candidate, shown, felt, noted }: Weighed): Row {
  const times = old === 0 ? (candidate === 0 ? 1 : Infinity) : candidate / old;
  const heavy = candidate >= felt;
  const verdict = heavy && times >= BESIDE_RED_RATIO ? 'RED' : heavy && times >= noted ? 'note' : 'ok';
  return { what, old: shown(old), candidate: shown(candidate), times, verdict };
}

const least = (runs: Measured[], value: (run: Measured) => number) => Math.min(...runs.map(value));
const most = (runs: Measured[], value: (run: Measured) => number) => Math.max(...runs.map(value));
const startsOf = ({ starts }: Measured) => Object.values(starts).reduce((sum, count) => sum + count, 0);

// Of several runs the shortest time counts, the one the machine disturbed least, and the highest memory, the one a limit meets.
export function costs({ old, candidate }: Sides): Row[] {
  const kinds = [...new Set([...old, ...candidate].flatMap(({ peaks }) => Object.keys(peaks)))].sort();
  const seen = kinds.filter((kind) => [...old, ...candidate].some(({ peaks }) => (peaks[kind] ?? 0) >= SEEN_BYTES));
  const both = (pick: (runs: Measured[]) => number) => ({ old: pick(old), candidate: pick(candidate) });
  const time = { shown: seconds, felt: FELT_MS, noted: NOISE };
  const memory = { shown: megabytes, felt: FELT_BYTES, noted: NOISE };
  return [
    weigh({ what: 'processor time', ...both((runs) => least(runs, (run) => run.cpuMs)), ...time }),
    weigh({ what: 'time on the clock', ...both((runs) => least(runs, (run) => run.wallMs)), ...time }),
    ...seen.map((kind) => weigh({ what: `most memory of ${KINDS[kind] ?? kind}`, ...both((runs) => most(runs, (run) => run.peaks[kind] ?? 0)), ...memory })),
    weigh({ what: 'most memory of all at once', ...both((runs) => most(runs, (run) => run.together)), ...memory }),
    weigh({ what: 'programs started', ...both((runs) => most(runs, startsOf)), shown: String, felt: 1, noted: 1 + Number.EPSILON }),
  ];
}

export function besideEachOther(sides: Sides, allowed: Allowed[]): Judged {
  const steady = [...sameEachTime('the old version', sides.old), ...sameEachTime('the candidate', sides.candidate)];
  const answers = sameFindings(sides, allowed);
  const rows = costs(sides);
  const told = ({ what, times, old, candidate }: Row) => `${what}: ${candidate} beside ${old}, ${times!.toFixed(2)} times as much`;
  return {
    rows: [...rows, answers.row],
    problems: [...steady, ...answers.problems, ...rows.filter(({ verdict }) => verdict === 'RED').map(told)],
    notes: [...answers.notes, ...rows.filter(({ verdict }) => verdict === 'note').map(told)],
  };
}
