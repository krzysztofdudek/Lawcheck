import { call } from './call.mjs';
import { late, NO_PATHS, noResult, notFound } from './messages.mjs';
import { cutPoints, firstLine } from './text.mjs';

export const ANSWERS = ['lawcheck: PASS  ', 'lawcheck: FAIL  ', 'lawcheck: ERROR  '];

// Yarn 1 ends a passing run with Done in and a failing one with info Visit, both on standard output.
function isOfYarn(line) {
  return line.startsWith('Done in ') || line.startsWith('info Visit ');
}

export function outputOf(stdout, runner) {
  const lines = stdout.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const at = lines.findIndex((line) => line.startsWith('lawcheck: ') || line.startsWith('Lawcheck '));
  if (at < 0) return [];
  const kept = lines.slice(at);
  if (runner === 'yarn' && kept.length > 1 && isOfYarn(kept[kept.length - 1])) kept.pop();
  return kept;
}

function refusesPaths(code, output) {
  if (code !== 2) return false;
  const marked = output.filter((line) => line.includes('error['));
  return marked.length > 0 && marked.every((line) => line.includes('error[usage]'));
}

function isAnswer(isCheck, code, output) {
  if (output.length === 0) return false;
  if (!isCheck) return [0, 2].includes(code);
  return [0, 1, 2].includes(code) && ANSWERS.some((start) => output[0].startsWith(start));
}

function whyNoAnswer({ stderr, code, signal }) {
  const said = stderr.split('\n').map((line) => line.replace(/\r$/, '')).find((line) => line.trim() !== '');
  return said === undefined ? noResult(code ?? signal) : cutPoints(said, 200);
}

export async function runLawcheck(runner, args, root, run) {
  const result = await call([...runner.words, ...args], root, run);
  const output = outputOf(result.stdout, runner.name);
  const notRun = (reason) => ({ ran: false, reason, output });
  if (result.error !== null) return notRun(result.error.code === 'ENOENT' ? notFound(runner.words[0]) : firstLine(result.error.message));
  if (result.timedOut) return { ...notRun(late(run.deadline.seconds)), late: true };
  const isCheck = args[0] === 'check';
  if (isCheck && refusesPaths(result.code, output)) return notRun(NO_PATHS);
  if (isAnswer(isCheck, result.code, output)) return { ran: true, code: result.code, output };
  return notRun(whyNoAnswer(result));
}
