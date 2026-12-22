import { Spans } from './spans.js';
import { present } from '../text/present.js';

export interface AnswerFinding {
  line: number | null;
  message: string;
}

export type Checked = { verdict: 'pass' | 'fail'; findings: AnswerFinding[] } | { problem: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsed(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) && Object.hasOwn(value, 'verdict') ? value : null;
  } catch {
    // A model wraps its JSON in prose or a fence as it likes, so most pieces tried here are no JSON.
    return null;
  }
}

function fenced(answer: string): string | null {
  const open = answer.indexOf('```');
  if (open < 0) return null;
  let start = open + 3;
  if (answer.startsWith('json', start)) start += 4;
  const close = answer.indexOf('```', start);
  if (close < 0) return null;
  return answer.slice(start, close).trim();
}

interface VerdictObject {
  object: Record<string, unknown>;
  twice: boolean;
  start: number;
  end: number;
}

function verdictObjects(answer: string): VerdictObject[] {
  const spans = new Spans(answer);
  const found: VerdictObject[] = [];
  for (let start = answer.indexOf('{'); start >= 0; start = answer.indexOf('{', start + 1)) {
    const span = spans.at(start);
    if (span === null || span.verdicts === 0) continue;
    const object = parsed(answer.slice(start, span.end + 1));
    if (object === null) continue;
    found.push({ object, twice: span.verdicts > 1, start, end: span.end });
    start = span.end;
  }
  return found;
}

function taken(answer: string): { object: Record<string, unknown> | null; found: VerdictObject[] | null } {
  const whole = parsed(answer.trim());
  if (whole !== null) return { object: whole, found: null };
  const found = verdictObjects(answer);
  const inFence = fenced(answer);
  const object = inFence === null ? null : parsed(inFence);
  const chosen = object ?? found[found.length - 1]?.object ?? null;
  if (chosen !== null && chosen.verdict === 'fail') return { object: chosen, found };
  return { object: found.findLast((candidate) => candidate.object.verdict === 'fail')?.object ?? chosen, found };
}

export function takeAnswer(answer: string): Record<string, unknown> | null {
  return taken(answer).object;
}

// JSON.parse keeps the last of two equal keys, so an object that holds a fail and then a pass under the same key would read as the pass; and a verdict that is neither word beside a pass may be a fail the model misspelled.
function doubtedPass(found: VerdictObject[]): string | null {
  if (found.some((candidate) => candidate.twice)) return 'an object of the answer holds the key verdict twice';
  const other = found.find((candidate) => candidate.object.verdict !== 'pass' && candidate.object.verdict !== 'fail');
  return other === undefined ? null : `a pass stands beside the verdict ${JSON.stringify(other.object.verdict)}, which is not "pass" or "fail"`;
}

// A verdict key with the value "fail" that no verdict object of the answer holds stands in text that does not parse, such as an object with a trailing comma, so the answer may carry a fail that the reading never saw. The key and the word may be written with \u escapes, as JSON allows.
function inAnySpelling(word: string): string {
  const code = (letter: string) => letter.charCodeAt(0).toString(16).replace(/[a-f]/g, (digit) => `[${digit}${digit.toUpperCase()}]`);
  return [...word].map((letter) => `(?:${letter}|\\\\u00${code(letter)})`).join('');
}

const FAIL_VERDICT = new RegExp(`"${inAnySpelling('verdict')}"\\s*:\\s*"${inAnySpelling('fail')}"`, 'g');

function unreadFail(answer: string, found: VerdictObject[]): boolean {
  let next = 0;
  for (const match of answer.matchAll(FAIL_VERDICT)) {
    while (next < found.length && present(found[next]).end < match.index) next++;
    if (next >= found.length || present(found[next]).start > match.index) return true;
  }
  return false;
}

function findingLineProblem(line: unknown, lineCount: number): string | null {
  if (line === undefined || line === null) return null;
  if (typeof line === 'number' && Number.isInteger(line) && line >= 1 && line <= lineCount) return null;
  if (typeof line === 'number' && (Number.isInteger(line) || !Number.isFinite(line))) {
    return `a finding is at line ${String(line)}, outside lines 1 to ${lineCount}`;
  }
  const shownLine = JSON.stringify(line) ?? String(line);
  return `a finding's line is ${shownLine.length > 20 ? `${shownLine.slice(0, 20)}…` : shownLine}, not a whole number`;
}

export function checkFindings(findings: unknown, lineCount: number): AnswerFinding[] | { problem: string } {
  if (!Array.isArray(findings)) return { problem: 'its findings are no list' };
  const out: AnswerFinding[] = [];
  const items: unknown[] = findings;
  for (const item of items) {
    if (!isObject(item)) return { problem: 'a finding is no object' };
    const { line, message } = item;
    if (typeof message !== 'string' || message.trim() === '') return { problem: 'a finding has no message' };
    const problem = findingLineProblem(line, lineCount);
    if (problem !== null) return { problem };
    out.push({ line: typeof line === 'number' ? line : null, message });
  }
  return out;
}

function passProblem(answer: string, found: VerdictObject[]): string | null {
  const doubt = doubtedPass(found);
  if (doubt !== null) return doubt;
  return unreadFail(answer, found) ? 'a pass stands beside a verdict "fail" that is no JSON object' : null;
}

export function checkAnswer(answer: string, lineCount: number): Checked {
  const { object, found } = taken(answer);
  if (object === null) return { problem: 'the answer holds no JSON object with a verdict' };
  const verdict = object.verdict;
  if (verdict !== 'pass' && verdict !== 'fail') return { problem: `the verdict is ${JSON.stringify(verdict)}, not "pass" or "fail"` };
  const doubt = verdict === 'pass' ? passProblem(answer, found ?? verdictObjects(answer)) : null;
  if (doubt !== null) return { problem: doubt };
  const findings = checkFindings(object.findings === undefined ? [] : object.findings, lineCount);
  if (!Array.isArray(findings)) return findings;
  if (verdict === 'pass' && findings.length > 0) return { problem: 'a pass comes with findings' };
  if (verdict === 'fail' && findings.length === 0) return { problem: 'a fail comes with no finding' };
  return { verdict, findings };
}

export function cleanMessage(message: string): string {
  return message.replace(/\r\n|[\n\r]/g, ' ').trim();
}
