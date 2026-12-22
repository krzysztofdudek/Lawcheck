import { trackedLinks } from '../../adapters/git/links.js';
import type { Git } from '../../adapters/git/git.js';
import { workTreeTop } from '../../adapters/git/questions.js';
import { rulesDeadline } from '../../adapters/rule-host/clock.js';
import { linksOut, runnerProblem } from '../../adapters/rule-host/root.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import type { ErrorItem } from '../../core/report/shapes.js';

function linkError(link: { path: string; target: string }): ErrorItem {
  const message = `the link leads to ${link.target}, outside the git work tree and Lawcheck's folder, and a script rule could read through it`;
  return errorItem('link-outside-root', message, { file: link.path });
}

// Called before the first script rule or companion of a run, since a runner that cannot keep its limits may run none.
export function guardRunner(git: Git, root: string): void {
  const unsupported = runnerProblem(root);
  if (unsupported !== null) throw new Stop([errorItem('path-unsupported', unsupported)]);
  const out = linksOut(root, workTreeTop(git, root), trackedLinks(git, root));
  if (out.length > 0) throw new Stop(out.map(linkError));
}

export async function withinRulesTime<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const deadline = rulesDeadline();
  try {
    return await work(deadline.signal);
  } finally {
    deadline.clear();
  }
}
