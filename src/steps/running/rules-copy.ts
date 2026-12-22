import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import type { LawAt } from '../opening/commit-law.js';
import { writeRules } from '../opening/commit-rules.js';
import type { RunningTools } from './running-tools.js';

export interface RulesOfCommit {
  // The folder the rules load from.
  modules: string;
  copy: CopyOfRules;
  release(): void;
}

// again is the command that runs these rules once more, for the errors that name a file of the copy.
export function rulesOfCommit({ disk, rules }: Pick<RunningTools, 'disk' | 'rules'>, root: string, at: LawAt, again: string): RulesOfCommit {
  const written = writeRules(disk, root, at);
  return { modules: written.folder, copy: rules.copyOfRules(written.folder, at.ref, again, at.nameOf), release: () => written.release() };
}
