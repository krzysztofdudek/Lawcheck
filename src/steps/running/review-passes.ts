import { FULL_NEXT, VerdictsUnreadable } from '../../core/doors/verdicts.js';
import type { Passes } from '../../core/doors/verdicts.js';
import type { TypedFile } from '../../core/law/typing.js';
import { fileUnreadable, Stop } from '../../core/report/errors.js';
import { VERDICTS } from '../../core/report/paths.js';
import { count, plural } from '../../core/text/numbers.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import { pairedWith, resolveCompanions } from './portion/companions.js';
import type { CompanionRun } from './portion/companions.js';
import { reviewOf } from './portion/review-state.js';
import type { ReviewRun } from './portion/review-state.js';
import type { RunTools } from '../opening/run-tools.js';
import type { RunningTools } from './running-tools.js';
import { guardRunner, withinRulesTime } from './script-guard.js';

type RoomRun = Omit<CompanionRun, 'signal'>;

export async function verdictRoom(tools: RunningTools, reviews: ReviewRun, run: RoomRun, typed: TypedFile[]): Promise<string> {
  const { root, law, reviewers } = reviews;
  const paired = pairedWith(reviewers, typed);
  // The run guarded the runner only for the files it judges, and this counts every file of the law, so a run that judged none of a companion's files has not guarded it.
  if (paired.length > 0) guardRunner(tools, root);
  const companions = await withinRulesTime(tools.rules, (signal) => resolveCompanions(tools, { ...run, signal }, paired));
  const every = { ...reviews, companions };
  const needed = new Set<string>();
  const ids = waivable(law);
  for (const file of typed) {
    const bound = file.rules.filter((rule) => reviewers.has(rule));
    if (bound.length === 0) continue;
    const reviewed = { path: file.path, text: file.text, waivers: waiversIn(file, ids).waivers };
    for (const rule of bound) needed.add(reviewOf(every, reviewed, rule).pair);
  }
  const counted = tools.verdicts.countPasses(root, needed);
  const held = `of its ${count(counted.held)} ${counted.held === 1 ? 'pass' : 'passes'} the files of this tree need ${count(counted.needed)}`;
  return `${held}, and a review of every file of this law would take ${plural(needed.size, 'reviewer call')}`;
}

export function recordedPasses({ verdicts }: Pick<RunTools, 'verdicts'>, { root, law }: Pick<ReviewRun, 'root' | 'law'>): Passes {
  return verdicts.readPasses(root, law.signers);
}

export async function passesWith(tools: Pick<RunTools, 'verdicts'>, reviews: ReviewRun, roomOf: () => Promise<string>): Promise<Passes> {
  try {
    return recordedPasses(tools, reviews);
  } catch (error) {
    if (!(error instanceof VerdictsUnreadable) || !error.cause.startsWith('it holds more')) throw error;
    throw new Stop([fileUnreadable(VERDICTS, error.cause, { next: FULL_NEXT, also: await roomOf() })]);
  }
}
