import { Unwritable } from '../../core/doors/disk.js';
import type { FolderCopy } from '../../core/doors/disk.js';
import { thenRun } from '../../core/report/next-steps.js';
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

interface ToWrite {
  root: string;
  at: LawAt;
  again: string;
}

function writtenRules(disk: RunningTools['disk'], { root, at, again }: ToWrite): FolderCopy {
  try {
    return writeRules(disk, root, at);
  } catch (error) {
    if (at.nameOf === undefined || !(error instanceof Unwritable)) throw error;
    const step = error.path === '.lawcheck' ? 'put a folder of this repository in place of .lawcheck' : `make ${error.path} writable`;
    throw new Unwritable(error.path, error.cause, thenRun(step, again));
  }
}

// again is the command that runs these rules once more, for the errors that name a file of the copy.
export function rulesOfCommit({ disk, rules }: Pick<RunningTools, 'disk' | 'rules'>, root: string, at: LawAt, again: string): RulesOfCommit {
  const written = writtenRules(disk, { root, at, again });
  return { modules: written.folder, copy: rules.copyOfRules(written.folder, at.ref, again, at.nameOf), release: () => written.release() };
}
