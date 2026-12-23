import type { Settled } from '../../core/judgement/settle.js';
import { rulesOfScope } from '../../core/law/law.js';
import { LAW, touchesLaw } from '../../core/report/paths.js';
import { namedAs } from '../../core/rule-answers/outcome-error.js';
import type { NameOf } from '../../core/rule-answers/outcome-error.js';
import type { Report } from '../../core/report/shapes.js';
import { addedWaiversLine, olderLine, projectNotRunLine, settledLines, judgedByFolderLine, lawChangedLine, lawEditedLine } from '../../output/check-notes.js';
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
  for (const finding of [...report.findings, ...report.debt]) {
    if ((finding.code === 'uses-not-read' && finding.file === LAW) || finding.project === 'whole') finding.file = file;
  }
  if (report.next) report.next = { ...report.next, text: stepAsNamed(report.next.text, nameOf) };
}

// A rule whose every blocking finding stands outside the files of the change may have been broken before it.
function olderThanChange({ findings }: Report, base: string | null, changed: Set<string>): string | null {
  if (base === null) return null;
  const blocks = findings.filter(({ project, severity }) => project !== undefined && severity === 'error');
  const inChange = new Set(blocks.filter(({ project, file }) => project === 'file' && changed.has(file)).map(({ code }) => code));
  return olderLine([...new Set(blocks.map(({ code }) => code))].filter((rule) => !inChange.has(rule)));
}

function projectLines(report: Report, { chosen, law, kinds }: Front, { base, changed }: Pick<Change, 'base' | 'changed'>): string[] {
  const ofProject = rulesOfScope(law, kinds.scripts, 'project');
  const line = chosen === null ? olderThanChange(report, base, changed) : projectNotRunLine(ofProject.length);
  return line === null ? [] : [line];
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
  notes.push(...projectLines(report, front, { base, changed }));
  const unseen = chosen === null ? unseenRepositories(tools.git, root, listed, law) : null;
  if (unseen !== null) notes.push(unseen);
  notes.push(...elsewhere);
  report.note = notes.length === 0 ? null : notes.join('\n');
  report.law = folder ?? lawFrom;
  if (folder !== null) nameTheFolder(report, namesIn(folder));
}
