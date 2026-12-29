import { fit } from './fit.mjs';
import { startDir } from './hosts.mjs';
import { runPrime } from './lawcheck.mjs';
import * as say from './messages.mjs';
import { findRoot, runnerAt } from './repository.mjs';
import { cutPoints } from './text.mjs';

// The two sources of a start that goes on with a session whose user has the message already.
const GOES_ON = ['resume', 'compact'];

export async function sessionStart(input, run) {
  const { host } = run;
  const dir = startDir(input, host);
  if (dir === null) return {};
  const root = findRoot(dir);
  if (root === null) return host.context(say.noLaw(host.setup));
  const runner = runnerAt(root);
  if ('bad' in runner) return host.context(say.badRunner(cutPoints(runner.bad, 40)));
  const result = await runPrime(runner, root, run);
  if (!result.ran) return host.context(say.primeNotRun(runner.cmd, result.reason, runner.install));
  const law = fit(result.output);
  const noReviewer = result.output.some((line) => line.startsWith(say.PRIME_NO_REVIEWER));
  if (!noReviewer || GOES_ON.includes(input.source)) return host.context(law);
  const message = say.noReviewer(runner.cmd);
  return host.tellsUser ? { ...host.context(law), systemMessage: message } : host.context(`${law}\n\n${say.tellAtStart(message)}`);
}
