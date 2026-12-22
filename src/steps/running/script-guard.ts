import type { OpenRunners, RulesDoor, RulesTime } from '../../core/doors/rules.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import type { RunningTools } from './running-tools.js';

function linkError(link: { path: string; target: string }): ErrorItem {
  const message = `the link leads to ${link.target}, outside the git work tree and Lawcheck's folder, and a script rule could read through it`;
  return errorItem('link-outside-root', message, { file: link.path });
}

// Called before the first script rule or companion of a run, since a runner that cannot keep its limits may run none.
export function guardRunner({ git, rules }: Pick<RunningTools, 'git' | 'rules'>, root: string): void {
  const unsupported = rules.runnerProblem(root);
  if (unsupported !== null) throw new Stop([errorItem('path-unsupported', unsupported)]);
  const out = rules.linksOut(root, git.workTreeTop(root), git.trackedLinks(root));
  if (out.length > 0) throw new Stop(out.map(linkError));
}

// The runners of a run and the time its rules share, for as long as the work lasts.
export async function withRunners<T>(rules: RulesDoor, work: (open: { runners: OpenRunners; time: RulesTime }) => Promise<T>): Promise<T> {
  const runners = rules.open();
  try {
    return await work({ runners, time: rules.rulesTime() });
  } finally {
    await runners.close();
  }
}
