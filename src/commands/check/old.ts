import type { RulesTime } from '../../core/doors/rules.js';
import { settleChange, toAsk, whoFound } from '../../core/judgement/settle.js';
import type { Uncompared } from '../../core/judgement/settle.js';
import type { Report } from '../../core/report/shapes.js';
import { forkOf } from '../../steps/opening/law-changes.js';
import type { Change } from '../../steps/opening/change.js';
import { judgeOldTexts } from '../../steps/running/portion/old-judged.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { untypedFindings } from '../../steps/running/untyped.js';
import type { Front } from './front.js';

export interface Settling {
  front: Front;
  change: Change;
  strict: boolean;
  // The one clock of the script rules, and those of them that can read files of their own.
  time: RulesTime;
  reading: Set<string>;
}

// Moves the findings that the base held already from the change to the debt. With no base there is nothing to compare with, and with no finding git is asked for no old text.
export async function settleOldFindings(tools: RunningTools, report: Report, settling: Settling): Promise<Uncompared[]> {
  const { front, change: { base, changed }, strict, time, reading } = settling;
  if (base === null) return [];
  const { root, law, files, read, typed, untyped, modules, copy, kinds: { scripts, reviewers } } = front;
  const asked = whoFound(report, new Set(scripts));
  const wanted = toAsk(report, asked, reading);
  const fork = wanted.size === 0 ? null : forkOf(tools.git, root, base);
  const old = fork === null
    ? { findings: [], newLines: new Map<string, Set<number>>(), uncompared: [], reading: new Set<string>() }
    : await judgeOldTexts(tools, {
        root, law, files, read, typed, untyped, changed, fork, wanted, reviewers, modules, time,
        untypedAt: (paths) => untypedFindings(law, paths),
        ...(copy === undefined ? {} : { copy }),
      });
  return settleChange(report, { ...old, reading: new Set([...old.reading, ...reading]) }, { asked, strict });
}
