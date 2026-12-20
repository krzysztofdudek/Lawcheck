import { fit } from '../lib/fit.mjs';
import { startDir } from '../lib/hosts.mjs';
import { runLawcheck } from '../lib/lawcheck.mjs';
import * as say from '../lib/messages.mjs';
import { findRoot, runnerAt } from '../lib/repository.mjs';
import { blank, readState, removeOld, stateFile, writeState } from '../lib/state.mjs';
import { cutPoints } from '../lib/text.mjs';

function tellOfReviewer(host, primed, law, cmd) {
  if (!host.tellsUser) return host.context('SessionStart', `${law}\n\n${say.tellAtStart(say.noReviewer(cmd))}`);
  return { ...primed, systemMessage: say.noReviewer(cmd) };
}

export async function sessionStart(input, run) {
  const { host } = run;
  removeOld();
  const root = findRoot(startDir(input));
  const done = (text) => host.context('SessionStart', text);
  if (root === null) return done(say.noLaw(host.setup));
  const runner = runnerAt(root);
  if ('bad' in runner) return done(say.badRunner(cutPoints(runner.bad, 40)));
  const result = await runLawcheck(runner, ['prime'], root, run);
  if (!result.ran) return done(say.primeNotRun(runner.cmd, result.reason, runner.install));
  const law = fit(null, result.output);
  const primed = done(law);
  if (!result.output.some((line) => line.startsWith(say.PRIME_NO_REVIEWER))) return primed;
  const file = stateFile(host.sessionId(input));
  const state = readState(file) ?? blank(root, null);
  if (state.reviewer_told === true) return primed;
  try {
    writeState(file, { ...state, reviewer_told: true });
  } catch {}
  return tellOfReviewer(host, primed, law, runner.cmd);
}
