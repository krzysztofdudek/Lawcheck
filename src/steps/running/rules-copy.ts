import type { Git } from '../../adapters/git/git.js';
import { copyOfRules } from '../../adapters/rule-host/copy-of-rules.js';
import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import type { LawAt } from '../opening/commit-law.js';
import { writeRules } from '../opening/commit-rules.js';

export interface RulesOfCommit {
  // The folder the rules load from.
  modules: string;
  copy: CopyOfRules;
  release(): void;
}

// again is the command that runs these rules once more, for the errors that name a file of the copy.
export function rulesOfCommit(git: Git, root: string, at: LawAt, again: string): RulesOfCommit {
  const written = writeRules(git, root, at);
  return { modules: written.folder, copy: copyOfRules(written.folder, at.ref, again), release: () => written.release() };
}
