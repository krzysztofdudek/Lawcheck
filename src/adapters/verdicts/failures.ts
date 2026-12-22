import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL } from '../../core/report/paths.js';
import { checkFindings } from '../../core/review/answer.js';
import type { AnswerFinding } from '../../core/review/answer.js';
import { writing } from './errors.js';
import { textOrNull } from './local-folder.js';

const FAILURES = `${LOCAL}/failures`;

function failurePath(root: string, key: string): string {
  return join(root, FAILURES, `${key}.json`);
}

function failureText(root: string, key: string): string | null {
  try {
    return textOrNull(failurePath(root, key));
  } catch {
    // A kept failure that cannot be read is no kept failure, and the reviewer is asked again.
    return null;
  }
}

function recordIn(text: string): { rule?: unknown; findings?: unknown } | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value !== 'object' || value === null || Array.isArray(value) ? null : value;
  } catch {
    // A kept failure that is no JSON is no kept failure, and the reviewer is asked again.
    return null;
  }
}

export function keptFailure(root: string, key: string, rule: string, lineCount: number): AnswerFinding[] | null {
  const text = failureText(root, key);
  const record = text === null ? null : recordIn(text);
  if (record === null || record.rule !== rule) return null;
  const findings = checkFindings(record.findings, lineCount);
  return Array.isArray(findings) && findings.length > 0 ? findings : null;
}

export function makeFailures(root: string): void {
  writing(FAILURES, () => mkdirSync(join(root, FAILURES), { recursive: true }));
}

export function keepFailure(root: string, key: string, rule: string, findings: AnswerFinding[]): void {
  makeFailures(root);
  writing(FAILURES, () => writeFileSync(failurePath(root, key), JSON.stringify({ rule, findings }) + '\n'));
}

export function dropFailure(root: string, key: string): void {
  writing(FAILURES, () => rmSync(failurePath(root, key), { force: true }));
}
