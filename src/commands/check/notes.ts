import type { Settled } from '../../core/judgement/settle.js';
import { LAW, touchesLaw } from '../../core/report/paths.js';
import { namedAs } from '../../core/rule-answers/outcome-error.js';
import type { NameOf } from '../../core/rule-answers/outcome-error.js';
import type { Report } from '../../core/report/shapes.js';
import { addedWaiversLine, settledLines, judgedByFolderLine, lawChangedLine, lawEditedLine } from '../../output/check-notes.js';
import { shownWith } from '../../output/safe.js';
import type { Change } from '../../steps/opening/change.js';
import { lawChanges } from '../../steps/opening/law-changes.js';
import { namesIn, stepAsNamed } from '../../steps/opening/folder-law.js';
import { unseenRepositories } from '../../steps/opening/other-repositories.js';
import type { RunTools } from '../../steps/opening/run-tools.js';
import type { Front } from './front.js';
import type { CheckOptions } from './options.js';

export interface Noted {
  options: CheckOptions;
  front: Front;
  change: Change;
  // What could not be compared with the base, and so counts as new, and the rules that hide a number in their message.
  settled: Settled;
}

// What Lawcheck itself finds in the law stands in the law that judged.
function nameTheFolder(report: Report, nameOf: NameOf): void {
  const file = nameOf(LAW);
  const unread = [...report.findings, ...(report.notRead?.findings ?? [])].filter(({ code }) => code === 'uses-not-read');
  for (const finding of unread) if (finding.file === LAW) finding.file = file;
  if (report.next) report.next = { ...report.next, text: stepAsNamed(report.next.text, nameOf) };
}

export function addNotes(tools: RunTools, report: Report, { options, front, change: { base, changed }, settled }: Noted): void {
  const { root, law, files, listed, chosen, elsewhere } = front;
  const { full, lawFrom, law: folder } = options;
  const notes: string[] = [];
  report.lawChanged = base !== null && [...changed].some(touchesLaw);
  if (folder !== null) notes.push(judgedByFolderLine(shownWith(tools.hide)(folder)));
  if (folder === null && base !== null && report.lawChanged) {
    const told = lawChanges(tools, { root, base, files, changed });
    if (!full && lawFrom === null) notes.push(lawChangedLine(options.base));
    if (told.length > 0) {
      report.lawChanges = told;
      notes.push(lawEditedLine(told, lawFrom));
    }
  }
  const addedLine = addedWaiversLine(report.waivers, shownWith(tools.hide));
  if (addedLine !== null) notes.push(addedLine);
  notes.push(...settledLines(settled, shownWith(tools.hide)).map((line) => (folder === null ? line : namedAs(line, namesIn(folder)))));
  const unseen = chosen === null ? unseenRepositories(tools.git, root, listed, law) : null;
  if (unseen !== null) notes.push(unseen);
  notes.push(...elsewhere);
  report.note = notes.length === 0 ? null : notes.join('\n');
  report.law = folder ?? lawFrom;
  if (folder !== null) nameTheFolder(report, namesIn(folder));
}
