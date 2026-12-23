import { MESSAGE_CHARS } from '../report/limits.js';
import { count, points, withAmount } from '../text/numbers.js';
import { NO_FILE } from './shapes.js';
import type { RawFinding, RuleFile } from './shapes.js';

export function normalizeMessage(message: string): string {
  return message.replace(/\r\n|[\n\r]/g, ' ');
}

function valueName(value: unknown): string {
  if (typeof value === 'string') return `the string ${JSON.stringify(value.length > 20 ? `${value.slice(0, 20)}…` : value)}`;
  if (typeof value === 'bigint') return `the bigint ${value}n`;
  if (typeof value === 'number') return `the number ${String(value)}`;
  if (Array.isArray(value)) return 'a list';
  return `a value of type ${typeof value}`;
}

function messageProblem(message: unknown): string | null {
  if (message === undefined || message === null || message === '') return 'a finding without a message';
  if (typeof message !== 'string') return `a finding whose message is ${valueName(message)}, not a string`;
  // The runner refuses a long message, but a rule can write past it, and a number written into each {amount} of a message of megabytes makes a text no string can hold.
  const length = points(message);
  return length > MESSAGE_CHARS ? `a message of ${count(length)} characters, and a message holds at most ${count(MESSAGE_CHARS)},` : null;
}

function placeProblem(path: unknown, file: RuleFile): string | null {
  if (path === undefined || path === file.path) return null;
  return typeof path === 'string' ? `a finding about '${path}'` : pathKindProblem(path);
}

function pathKindProblem(path: unknown): string {
  const kind = path === null ? 'null' : typeof path === 'object' && !Array.isArray(path) ? 'an object' : valueName(path);
  return `a finding whose file is ${kind}, not a path,`;
}

function integerProblem(line: unknown): string | null {
  return typeof line === 'number' && Number.isInteger(line) ? null : `a finding whose line is ${valueName(line)}, not an integer`;
}

export function lineProblem(line: unknown, lineCount: number): string | null {
  if (line === undefined || line === null) return null;
  if (typeof line !== 'number' || !Number.isInteger(line)) return integerProblem(line);
  if (lineCount === 0) return `a finding at line ${line}, though the file has no lines,`;
  return line < 1 || line > lineCount ? `a finding at line ${line}, outside lines 1 to ${lineCount}` : null;
}

function amountProblem(amount: unknown, message: string): string | null {
  if (amount === undefined) return null;
  if (typeof amount !== 'number') return 'a finding whose amount is no finite number';
  if (!Number.isFinite(amount)) return `a finding whose amount is the number ${amount}, not a finite number`;
  const length = points(withAmount(message, amount));
  return length > MESSAGE_CHARS ? `a message of ${count(length)} characters with its amount, and a message holds at most ${count(MESSAGE_CHARS)},` : null;
}

type Problem = { problem: string };

interface Given {
  message?: unknown;
  file?: unknown;
  line?: unknown;
  amount?: unknown;
}

// Gives the file of a finding, or what is wrong with the place it names.
type PlaceOf = (given: Given) => { file: string } | Problem;

function findingsIn(rule: string, value: unknown, place: PlaceOf): { findings: RawFinding[] } | Problem {
  if (!Array.isArray(value)) return { problem: 'no list' };
  const findings: RawFinding[] = [];
  const items: unknown[] = value;
  for (const item of items) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return { problem: 'a finding that is no object' };
    const given: Given = item;
    const { message, line, amount } = given;
    const problem = messageProblem(message);
    if (problem !== null) return { problem };
    const placed = place(given);
    if ('problem' in placed) return placed;
    const finding: RawFinding = { rule, file: placed.file, message: normalizeMessage(String(message)) };
    const wrong = amountProblem(amount, finding.message);
    if (wrong !== null) return { problem: wrong };
    if (typeof amount === 'number') finding.amount = amount;
    if (typeof line === 'number') finding.line = line;
    findings.push(finding);
  }
  return { findings };
}

export function validate(rule: string, value: unknown, file: RuleFile): { findings: RawFinding[] } | Problem {
  const lineCount = file.lines.length;
  return findingsIn(rule, value, ({ file: path, line }) => {
    const problem = placeProblem(path, file) ?? lineProblem(line, lineCount);
    return problem === null ? { file: file.path } : { problem };
  });
}

// A finding of a rule about the whole project names a file git lists, or none. Whether the file has the line is known once the file is read.
export function validateProject(rule: string, value: unknown, isListed: (path: string) => boolean): { findings: RawFinding[] } | Problem {
  return findingsIn(rule, value, ({ file, line }) => {
    if (file !== undefined && typeof file !== 'string') return { problem: pathKindProblem(file) };
    if (file !== undefined && !isListed(file)) return { problem: `a finding about '${file}', which is no file git lists here` };
    if (line === undefined || line === null) return { file: file ?? NO_FILE };
    if (file === undefined) return { problem: 'a finding with a line and no file' };
    const problem = integerProblem(line);
    return problem === null ? { file } : { problem };
  });
}

// What the module of a companion returned for one file.
export function pathsIn(value: unknown): string[] | { problem: string } {
  if (!Array.isArray(value)) return { problem: 'no list of paths' };
  const paths: string[] = [];
  const items: unknown[] = value;
  for (const item of items) {
    if (typeof item !== 'string') return { problem: 'a path that is no string' };
    paths.push(item);
  }
  return paths;
}
