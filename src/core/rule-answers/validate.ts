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
  return typeof message === 'string' ? null : `a finding whose message is ${valueName(message)}, not a string`;
}

function placeProblem(path: unknown, file: RuleFile): string | null {
  return path === undefined || path === file.path ? null : `a finding about '${String(path)}'`;
}

function lineProblem(line: unknown, lineCount: number): string | null {
  if (line === undefined || line === null) return null;
  if (!Number.isInteger(line)) return `a finding whose line is ${valueName(line)}, not an integer`;
  if (lineCount === 0) return `a finding at line ${line as number}, though the file has no lines,`;
  return (line as number) < 1 || (line as number) > lineCount ? `a finding at line ${line as number}, outside lines 1 to ${lineCount}` : null;
}

export function validate(rule: string, value: unknown, file: RuleFile): { findings: RawFinding[] } | { problem: string } {
  if (!Array.isArray(value)) return { problem: 'no list' };
  const findings: RawFinding[] = [];
  const lineCount = file.lines.length;
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return { problem: 'a finding that is no object' };
    const { message, file: path, line } = item as { message?: unknown; file?: unknown; line?: unknown };
    const problem = messageProblem(message) ?? placeProblem(path, file) ?? lineProblem(line, lineCount);
    if (problem !== null) return { problem };
    const finding: RawFinding = { rule, file: file.path, message: normalizeMessage(message as string) };
    if (line !== undefined && line !== null) finding.line = line as number;
    findings.push(finding);
  }
  return { findings };
}

// What the module of a companion returned for one file.
export function pathsIn(value: unknown): string[] | { problem: string } {
  if (!Array.isArray(value)) return { problem: 'no list of paths' };
  const paths: string[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'string') return { problem: 'a path that is no string' };
    paths.push(item);
  }
  return paths;
}
