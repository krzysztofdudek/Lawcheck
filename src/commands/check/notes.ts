import { touchesLaw } from '../../core/report/paths.js';
import type { Report } from '../../core/report/shapes.js';
import { addedWaiversLine, lawChangedLine, lawEditedLine } from '../../output/check-notes.js';
import { shownWith } from '../../output/safe.js';
import type { Change } from '../../steps/opening/change.js';
import { lawChanges } from '../../steps/opening/law-changes.js';
import { unseenRepositories } from '../../steps/opening/other-repositories.js';
import type { RunTools } from '../../steps/opening/run-tools.js';
import type { Front } from './front.js';
import type { CheckOptions } from './options.js';

export interface Noted {
  options: CheckOptions;
  front: Front;
  change: Change;
}

export function addNotes(tools: RunTools, report: Report, { options, front, change: { base, changed } }: Noted): void {
  const { root, law, files, listed, chosen, elsewhere } = front;
  const { full, lawFrom } = options;
  const notes: string[] = [];
  report.lawChanged = base !== null && [...changed].some(touchesLaw);
  if (base !== null && report.lawChanged) {
    const told = lawChanges(tools, { root, base, files, changed });
    if (!full && lawFrom === null) notes.push(lawChangedLine(options.base));
    if (told.length > 0) {
      report.lawChanges = told;
      notes.push(lawEditedLine(told, lawFrom));
    }
  }
  const addedLine = addedWaiversLine(report.waivers, shownWith(tools.hide));
  if (addedLine !== null) notes.push(addedLine);
  const unseen = chosen === null ? unseenRepositories(tools.git, root, listed, law) : null;
  if (unseen !== null) notes.push(unseen);
  notes.push(...elsewhere);
  report.note = notes.length === 0 ? null : notes.join('\n');
}
