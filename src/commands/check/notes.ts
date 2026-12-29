import type { Settled } from '../../core/judgement/settle.js';
import { rulesOfScope } from '../../core/law/law.js';
import { raiseOf } from '../../core/law/versions.js';
import { LAW, touchesLaw } from '../../core/report/paths.js';
import { namedAs } from '../../core/rule-answers/outcome-error.js';
import type { NameOf } from '../../core/rule-answers/outcome-error.js';
import type { Report } from '../../core/report/shapes.js';
import {
  addedWaiversLine,
  olderLine,
  projectNotRunLine,
  settledLines,
  judgedByFolderLine,
  lawChangedLine,
  lawEditedLine,
  looserLines,
  raiseLine,
} from '../../output/check-notes.js';
import { shownWith } from '../../output/safe.js';
import type { Change } from '../../steps/opening/change.js';
import { lawChanges, looserThanBase } from '../../steps/opening/law-changes.js';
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
  for (const finding of [...report.findings, ...report.debt, ...(report.notRead?.findings ?? [])]) {
    if ((finding.code === 'uses-not-read' && finding.file === LAW) || finding.project === 'whole') finding.file = file;
  }
  if (report.next) report.next = { ...report.next, text: stepAsNamed(report.next.text, nameOf) };
}

// Said also of a finding in a file of the change, which may have touched another line of it.
function olderThanChange({ findings }: Report, base: string | null): string | null {
  if (base === null) return null;
  const blocks = findings.filter(({ project, severity }) => project !== undefined && severity === 'error');
  return olderLine([...new Set(blocks.map(({ code }) => code))]);
}

function projectLines(report: Report, { chosen, law, kinds }: Front, base: string | null): string[] {
  const ofProject = rulesOfScope(law, kinds.scripts, 'project');
  const line = chosen === null ? olderThanChange(report, base) : projectNotRunLine(ofProject.length);
  return line === null ? [] : [line];
}

// What the run says of the law itself: which law judged, and what the change does to it.
function lawNotes(tools: RunTools, report: Report, { options, front, change: { base, fork, changed } }: Noted): string[] {
  const { root, law, files } = front;
  const { full, lawFrom, law: folder } = options;
  if (folder !== null) return [judgedByFolderLine(shownWith(tools.hide)(folder))];
  const raise = lawFrom === null ? raiseOf(law) : null;
  const notes = raise === null ? [] : [raiseLine(raise, law.version)];
  if (base === null || !report.lawChanged) return notes;
  const told = lawChanges(tools, { root, base, files, changed });
  if (!full && lawFrom === null) notes.push(lawChangedLine(options.base));
  if (told.length > 0) {
    report.lawChanges = told;
    notes.push(lawEditedLine(told, lawFrom));
  }
  // Under --law-from the law of the base judges, and its required folders say nothing of the new ones.
  const reports = (path: string) => lawFrom === null && (full || changed.has(path));
  const looser = fork === null || !changed.has(LAW) ? null : looserThanBase(tools, { root, fork, files, read: front.read, reports });
  return looser === null ? notes : [...notes, ...looserLines(looser, shownWith(tools.hide))];
}

export function addNotes(tools: RunTools, report: Report, noted: Noted): void {
  const { options, front, change: { base, changed }, settled } = noted;
  const { root, law, listed, chosen, elsewhere } = front;
  const { lawFrom, law: folder } = options;
  report.lawChanged = base !== null && [...changed].some(touchesLaw);
  const notes = lawNotes(tools, report, noted);
  const addedLine = addedWaiversLine(report.waivers, shownWith(tools.hide));
  if (addedLine !== null) notes.push(addedLine);
  notes.push(...settledLines(settled, shownWith(tools.hide)).map((line) => (folder === null ? line : namedAs(line, namesIn(folder)))));
  notes.push(...projectLines(report, front, base));
  const unseen = chosen === null ? unseenRepositories(tools.git, root, listed, law) : null;
  if (unseen !== null) notes.push(unseen);
  notes.push(...elsewhere);
  report.note = notes.length === 0 ? null : notes.join('\n');
  report.law = folder ?? lawFrom;
  if (folder !== null) nameTheFolder(report, namesIn(folder));
}
