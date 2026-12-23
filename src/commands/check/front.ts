import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import { Stop } from '../../core/report/errors.js';
import { namesIn, nextAsGiven } from '../../steps/opening/folder-law.js';
import { openLaw } from '../../steps/opening/open-law.js';
import type { Opened } from '../../steps/opening/open-law.js';
import { inOtherRepositories } from '../../steps/opening/other-repositories.js';
import { selectTargets } from '../../steps/opening/targets.js';
import { bytesOf, typeAll } from '../../steps/opening/work-files.js';
import type { TypedFiles } from '../../steps/opening/work-files.js';
import type { CommandContext } from '../../steps/running/command.js';
import { againCommand } from './options.js';
import type { CheckOptions } from './options.js';

export interface Front extends Opened, TypedFiles {
  // The files the user named, or null when the run judges the change.
  chosen: string[] | null;
  elsewhere: string[];
  // The folder the rules load from, and how their errors name its files when it is a copy.
  modules: string;
  copy?: CopyOfRules;
}

export function openFront({ lawFrom, law: lawFolder, paths }: CheckOptions, { cwd, tools }: CommandContext): Front {
  const opened = openLaw(tools, { cwd, lawFrom, lawFolder, withContext: false });
  const { root, listed, files, read, kinds } = opened;
  const binary = (path: string) => bytesOf(read.startsBinary, path);
  const chosen = paths.length === 0 ? null : selectTargets({ tools, root, cwd, files, binary, lenient: true }, paths);
  const types = typeAll(tools, { ...opened, unreadable: kinds.unreadable });
  const elsewhere = chosen === null ? [] : inOtherRepositories(tools, { root, cwd, listed, words: paths }, chosen);
  return { ...opened, ...types, chosen, elsewhere, modules: root };
}

export function loadsRules({ kinds }: Front): boolean {
  return kinds.scripts.size > 0 || [...kinds.reviewers.values()].some((reviewer) => reviewer.companion !== null);
}

// The errors of a run under --law name the folder, and their next steps run this command again.
export async function underTheGivenLaw<T>(options: CheckOptions, hide: CommandContext['tools']['hide'], run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (options.law === null || !(error instanceof Stop)) throw error;
    throw new Stop(nextAsGiven(error.errors, namesIn(options.law), againCommand(options, hide)), error.calls);
  }
}
