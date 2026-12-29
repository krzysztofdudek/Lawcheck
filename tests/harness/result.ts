import { hasInternal, jsonProblem, outputProblem, stringsOf } from './invariants.ts';
import type { Expect, Start } from './scope.ts';
import { harnessSkip } from './skips.ts';

export type Problem = [string, string];

// What a run ended with, as its checks read it.
export interface Ended {
  start: Start;
  expect: Expect;
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  bytes: { stdout: Buffer[]; stderr: Buffer[] };
  // The signal the test sent, whether the run had to answer it with an exit code, and whether the harness ended the run at its budget.
  sent: NodeJS.Signals | null;
  caught: boolean;
  overran: boolean;
}

function isWhole(stdout: string): boolean {
  try {
    JSON.parse(stdout);
    return true;
  } catch {
    // Text that is cut is no JSON, and that is the answer here.
    return false;
  }
}

// A run the harness ended had either not finished its work or given its whole answer and then not ended, which no slow machine explains, so the message says which. Only a document of --json shows by itself that it is whole.
export function overrunProblem(budget: number, { stdout, lastMs, waits = [] }: { stdout: string; lastMs: number | null; waits?: string[] | undefined }): Problem {
  const printed = lastMs === null ? 'it had printed nothing' : `it last printed ${lastMs} ms after its start`;
  const whole = isWhole(stdout) ? ', and standard output holds a whole JSON document: it gave its answer and hung' : '';
  const threads = waits.length === 0 ? '' : `; its threads waited in: ${waits.join(', ')}`;
  return ['harness-6', `the run did not end within its budget of ${budget} ms; ${printed}${whole}${threads}`];
}

const CATCHABLE: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGHUP'];

export function caughtSignal(sent: NodeJS.Signals | null): boolean {
  return sent !== null && CATCHABLE.includes(sent) && !harnessSkip('a signal the test sent ends the run as docs/codes.md says (stopped, exit 2) and as decision 56 says (a hook, exit 0)');
}

function answerProblems({ start, code, stdout, sent }: Ended): Problem[] {
  const problems: Problem[] = [];
  if (start.kind === 'cli' && code !== 2) problems.push(['harness-1', `after ${sent} the tool exited with ${code}; a caught signal ends the tool as stopped, exit 2`]);
  if (start.kind === 'hook' && (code !== 0 || stdout !== '')) problems.push(['harness-1', `after ${sent} the hook exited with ${code} and printed ${JSON.stringify(stdout.slice(0, 100))}; decision 56 of design/decisions.md says it exits 0 with nothing printed`]);
  return problems;
}

function exitProblems(ended: Ended): Problem[] {
  const { code, signal, sent, caught, overran } = ended;
  const problems: Problem[] = [];
  if (signal !== null && !overran && !(sent === 'SIGKILL' && signal === 'SIGKILL') && !(sent !== null && signal === sent && !caught)) problems.push(['harness-1', `the run died by ${signal}${caught ? `; a caught ${sent} ends the run with an exit code` : ''}`]);
  if (code !== null && ![0, 1, 2].includes(code)) problems.push(['harness-1', `exit code ${code}`]);
  if (caught && signal === null) problems.push(...answerProblems(ended));
  return problems;
}

function hookDocument(stdout: string): { problem: string | null; document: unknown } {
  try {
    const document: unknown = JSON.parse(stdout);
    return { problem: document === null || typeof document !== 'object' || Array.isArray(document) ? 'the hook printed JSON that is not an object' : null, document };
  } catch {
    return { problem: `the hook printed something other than one JSON document: ${JSON.stringify(stdout.slice(0, 120))}`, document: undefined };
  }
}

// The JSON document the run printed: the tool's with --json, and a hook's.
function documentOf(ended: Ended): { problems: Problem[]; document: unknown } {
  const { start, code, signal, stdout, overran } = ended;
  let found: { problem: string | null; document: unknown } = { problem: null, document: undefined };
  if (start.kind === 'cli' && start.args.includes('--json') && !overran && signal === null && !ended.caught) found = jsonProblem(stdout, code, ended.expect.schemas);
  if (start.kind === 'hook' && stdout !== '') found = hookDocument(stdout);
  return { problems: found.problem === null ? [] : [['harness-3', found.problem]], document: found.document };
}

function encodingProblems(bytes: Ended['bytes']): Problem[] {
  const problems: Problem[] = [];
  for (const where of ['stdout', 'stderr'] as const) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(bytes[where]));
    } catch {
      problems.push(['harness-2', `standard ${where === 'stdout' ? 'output' : 'error'} is not valid UTF-8`]);
    }
  }
  return problems;
}

function textProblems({ start, stdout, stderr }: Ended, document: unknown): Problem[] {
  const texts: [string, string][] = [['standard error', stderr]];
  if (start.kind === 'cli' && document === undefined) texts.push(['standard output', stdout]);
  if (start.kind === 'hook' && document !== undefined) for (const text of stringsOf(document)) texts.push(['a string of the hook output', text]);
  const problems: Problem[] = [];
  for (const [where, text] of texts) {
    const problem = outputProblem(text);
    if (problem !== null) problems.push(['harness-2', `${where}: ${problem}`]);
  }
  return problems;
}

// What Lawcheck itself printed: valid UTF-8, no character of I-out-1, and no internal error unless the test expects one.
function outputProblems(ended: Ended, document: unknown): Problem[] {
  const { start, stdout, stderr } = ended;
  if (start.kind === 'program') return [];
  const problems = [...encodingProblems(ended.bytes), ...textProblems(ended, document)];
  const internal = start.kind === 'cli' ? hasInternal(stdout, document) : stringsOf(document).some((text) => hasInternal(text, undefined)) || hasInternal(stderr, undefined);
  if (internal && !ended.expect.internal && !(ended.caught && start.kind === 'cli')) problems.push(['harness-5', `the run ended with internal: ${JSON.stringify((document === undefined ? stdout : JSON.stringify(document)).slice(0, 300))}`]);
  return problems;
}

// Decision 18 of design/decisions.md: before its calls the tool writes one line to standard error with the number of calls and the provider, in fixed words.
const CALLS_LINE = /^(lawcheck: \d+ reviewer calls? to (anthropic|openai|google|openai-compatible|ollama|claude-code|codex|gemini-cli|copilot-cli|antigravity-cli)\n)?$/;

function contractStderr(start: Start): RegExp | null {
  if (start.kind !== 'cli') return null;
  if ((start.args[0] === 'check' && start.args.includes('--review')) || start.args[0] === 'try') return CALLS_LINE;
  return null;
}

function stderrProblems({ start, expect, stderr }: Ended): Problem[] {
  const byContract = contractStderr(start);
  if (expect.stderr !== undefined) {
    const matches = typeof expect.stderr === 'string' ? stderr === expect.stderr : expect.stderr.test(stderr);
    return matches ? [] : [['harness-4', `standard error is ${JSON.stringify(stderr.slice(0, 300))}, expected ${expect.stderr}`]];
  }
  if (start.kind !== 'program' && stderr !== '' && !(byContract !== null && byContract.test(stderr))) return [['harness-4', `standard error is not empty: ${JSON.stringify(stderr.slice(0, 300))}`]];
  return [];
}

// The checks of a run that read only what it ended with, in the order its problems are reported.
export function resultProblems(ended: Ended): { problems: Problem[]; document: unknown } {
  const { problems: read, document } = documentOf(ended);
  return { problems: [...exitProblems(ended), ...read, ...outputProblems(ended, document), ...stderrProblems(ended)], document };
}
