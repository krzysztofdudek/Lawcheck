import type { RuleFile } from '../../core/rule-answers/shapes.js';
import type { Opened } from '../../steps/opening/open-law.js';
import { typeAll } from '../../steps/opening/work-files.js';
import { resolveCompanions } from '../../steps/running/portion/companions.js';
import type { Companions } from '../../steps/running/portion/companions.js';
import { Faults } from '../../steps/running/portion/faults.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { guardRunner, withRunners } from '../../steps/running/script-guard.js';

// A companion is code of the repository, so explain runs it, in the runner of script rules, only for a rule that has one.
export async function companionsFor(tools: RunningTools, opened: Opened, rules: string[], files: RuleFile[]): Promise<Companions> {
  const { root, kinds: { reviewers } } = opened;
  const paired = rules.filter((rule) => reviewers.get(rule)?.companion != null);
  if (paired.length === 0) return new Map();
  guardRunner(tools, root);
  const view = ruleView(tools.readers, { ...opened, cacheWrites: false }, typeAll(tools, opened).typed);
  const bound = paired.map((rule) => ({ rule, files }));
  const faults = new Faults();
  const companions = await withRunners(tools.rules, ({ runners, time }) => {
    return time.during(() => resolveCompanions({ view, reviewers, runners, signal: time.signal, faults }, bound));
  });
  faults.end();
  return companions;
}
