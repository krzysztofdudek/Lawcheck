import { FULL_NEXT, VerdictsUnreadable } from '../../core/doors/verdicts.js';
import type { Passes } from '../../core/doors/verdicts.js';
import type { TypeDef } from '../../core/law/law.js';
import type { TypedFile } from '../../core/law/typing.js';
import { fileUnreadable, Stop } from '../../core/report/errors.js';
import { VERDICTS } from '../../core/report/paths.js';
import { count, plural } from '../../core/text/numbers.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import { pairedWith, resolveCompanions } from './portion/companions.js';
import type { CompanionRun, Companions } from './portion/companions.js';
import { Faults } from './portion/faults.js';
import { reviewOf } from './portion/review-state.js';
import type { ReviewRun } from './portion/review-state.js';
import { ruleView } from './portion/script-view.js';
import type { Viewed } from './portion/script-view.js';
import { inPortions } from './portion/texts.js';
import type { Judged, PortionFile } from './portion/texts.js';
import type { RunTools } from '../opening/run-tools.js';
import type { RunningTools } from './running-tools.js';
import { guardRunner, withRunners } from './script-guard.js';

export interface FilesToReview<Type extends TypeDef | null> extends Pick<CompanionRun, 'view' | 'reviewers' | 'modules' | 'copy'> {
  files: Judged<Type>[];
}

// The files reviewer rules bind, one portion after another, with the files their companions name.
export async function eachReviewed<Type extends TypeDef | null>(
  tools: RunningTools,
  { files, ...asked }: FilesToReview<Type>,
  work: (portion: PortionFile<Type>[], companions: Companions) => void,
): Promise<void> {
  const { view, reviewers } = asked;
  if (pairedWith(reviewers, files).length > 0) guardRunner(tools, view.root);
  const faults = new Faults();
  await withRunners(tools.rules, ({ runners, time }) => {
    const run = { ...asked, runners, signal: time.signal, faults };
    return inPortions({ record: tools.record, source: view }, files, async (portion) => {
      work(portion, await time.during(() => resolveCompanions(run, pairedWith(reviewers, portion))));
    });
  });
  faults.end();
}

export interface RoomAsked extends Viewed, Pick<CompanionRun, 'modules' | 'copy'> {
  reviews: ReviewRun;
  typed: TypedFile[];
}

// Reads every file a reviewer rule binds, so it is asked only when the verdicts file is full.
export async function verdictRoom(tools: RunningTools, asked: RoomAsked): Promise<string> {
  const { root, law, read, modules, copy, typed, reviews } = asked;
  const { reviewers } = reviews;
  const files = typed.filter(({ rules }) => rules.some((rule) => reviewers.has(rule)));
  const needed = new Set<string>();
  const ids = waivable(law);
  await eachReviewed(tools, { view: ruleView(tools.readers, asked, typed), reviewers, modules, copy, files }, (portion, companions) => {
    const every = { ...reviews, read, companions };
    for (const file of portion) {
      const reviewed = { path: file.path, text: file.text, waivers: waiversIn(file, ids).waivers };
      for (const rule of file.rules.filter((id) => reviewers.has(id))) needed.add(reviewOf(every, reviewed, rule).pair);
    }
  });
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
