import { call } from './call.mjs';
import { late, noResult, notFound } from './messages.mjs';
import { cutPoints, firstLine } from './text.mjs';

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

function whyNoAnswer({ stderr, code, signal }) {
  const said = stderr.split('\n').map((line) => line.replace(/\r$/, '')).find((line) => line.trim() !== '');
  return said === undefined ? noResult(code ?? signal) : cutPoints(said, 200);
}

// prime exits 2 on a law it cannot read, and the errors it prints then are the agent's to see.
export async function runPrime(runner, root, run) {
  const result = await call([...runner.words, 'prime'], root, run);
  const notRun = (reason) => ({ ran: false, reason });
  if (result.error !== null) return notRun(result.error.code === 'ENOENT' ? notFound(runner.words[0]) : firstLine(result.error.message));
  if (result.timedOut) return notRun(late(run.deadline.seconds));
  const output = outputOf(result.stdout, runner.name);
  return output.length > 0 && [0, 2].includes(result.code) ? { ran: true, output } : notRun(whyNoAnswer(result));
}
