import { gitNow, gitRefusal, runtimeRefusal } from '../../steps/opening/environment.js';
import { belowTop, workTreeFault } from '../../steps/opening/root.js';
import { doctorStep, fail, ok, stepTo } from './rows.js';
import type { Found, Inputs, Row } from './rows.js';

export function nodeRow({ runtime }: Inputs): Row {
  const refused = runtimeRefusal(runtime);
  return refused === null ? ok(`Node ${runtime.node}; Lawcheck needs 24 or later`) : fail(refused.message, doctorStep(refused));
}

export function gitRow({ cwd, tools: { git }, gitText }: Inputs, { root }: Found): Row {
  const dir = root ?? cwd;
  const version = gitText === undefined ? gitNow(git, dir) : gitText();
  const old = version === null ? null : gitRefusal(version);
  if (old !== null) return fail(old.message, doctorStep(old));
  const fault = workTreeFault(git, dir);
  if (fault !== null) {
    const next = fault.next === undefined ? stepTo('run lawcheck doctor inside a git work tree, with git on the PATH') : doctorStep(fault);
    return fail(fault.message, next);
  }
  if (root === null) return ok('a git work tree');
  const below = belowTop(git, root);
  return ok(`a git work tree, and the law's root is ${below === '' ? 'its top' : `${below} below its top`}`);
}
