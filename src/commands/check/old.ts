import type { Reads } from '../../core/rule-answers/shapes.js';
import type { RulesTime } from '../../core/doors/rules.js';
import { settleChange, toAsk, whoFound } from '../../core/judgement/settle.js';
import type { Settled } from '../../core/judgement/settle.js';
import { rulesOfScope } from '../../core/law/law.js';
import type { Report } from '../../core/report/shapes.js';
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
  reading: Map<string, Reads>;
}

// Moves the findings that the base held already from the change to the debt. With no base there is nothing to compare with, and with no finding git is asked for no old text.
export async function settleOldFindings(tools: RunningTools, report: Report, settling: Settling): Promise<Settled> {
  const { front, change: { fork, changed }, strict, time, reading } = settling;
  if (fork === null) return { uncompared: [], numbers: [] };
  const { root, law, files, read, typed, untyped, modules, copy, kinds: { scripts, reviewers } } = front;
  const asked = whoFound(report, new Set(rulesOfScope(law, scripts, 'files')), new Set(rulesOfScope(law, scripts, 'project')));
  const wanted = toAsk(report, asked);
  const old = wanted.size === 0
    ? { findings: [], newLines: new Map<string, Set<number>>(), uncompared: [] }
    : await judgeOldTexts(tools, {
        root, law, files, read, typed, untyped, changed, fork, wanted, reading, reviewers, modules, time,
        inWorkTree: front.at === null,
        untypedAt: (paths) => untypedFindings(law, paths),
        ...(copy === undefined ? {} : { copy }),
      });
  return settleChange(report, old, { asked, strict });
}
