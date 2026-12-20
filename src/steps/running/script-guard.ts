import type { RulesDoor } from '../../core/doors/rules.js';
import { Stop } from '../../core/report/errors.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import type { RunningTools } from './running-tools.js';

function linkError(link: { path: string; target: string }): ErrorItem {
  const message = `the link leads to ${link.target}, outside the git work tree and Lawcheck's folder, and a script rule could read through it`;
  return { code: 'link-outside-root', file: link.path, line: null, message };
}

// Called before the first script rule or companion of a run, since a runner that cannot keep its limits may run none.
export function guardRunner({ git, rules }: Pick<RunningTools, 'git' | 'rules'>, root: string): void {
  const unsupported = rules.runnerProblem(root);
  if (unsupported !== null) throw new Stop([{ code: 'path-unsupported', file: null, line: null, message: unsupported }]);
  const out = rules.linksOut(root, git.workTreeTop(root), git.trackedLinks(root));
  if (out.length > 0) throw new Stop(out.map(linkError));
}

export async function withinRulesTime<T>(rules: RulesDoor, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const deadline = rules.rulesDeadline();
  try {
    return await work(deadline.signal);
  } finally {
    deadline.clear();
  }
}
