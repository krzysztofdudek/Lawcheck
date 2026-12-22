import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import { isBinary } from '../../core/text/lines.js';
import { openLaw } from '../../steps/opening/open-law.js';
import type { Opened } from '../../steps/opening/open-law.js';
import { inOtherRepositories } from '../../steps/opening/other-repositories.js';
import { selectTargets } from '../../steps/opening/targets.js';
import { bytesOf, typeAll } from '../../steps/opening/work-files.js';
import type { TypedFiles } from '../../steps/opening/work-files.js';
import type { CommandContext } from '../../steps/running/command.js';
import type { CheckOptions } from './options.js';

export interface Front extends Opened, TypedFiles {
  // The files the user named, or null when the run judges the change.
  chosen: string[] | null;
  elsewhere: string[];
  // The folder the rules load from, and how their errors name its files when it is a copy.
  modules: string;
  copy?: CopyOfRules;
}

export function openFront({ lawFrom, paths }: CheckOptions, { cwd, tools }: CommandContext): Front {
  const opened = openLaw(tools, { cwd, lawFrom, withContext: false });
  const { root, law, listed, files, read, kinds } = opened;
  const binary = (path: string) => isBinary(bytesOf(read, path));
  const chosen = paths.length === 0 ? null : selectTargets({ tools, root, cwd, files, binary, lenient: true }, paths);
  const types = typeAll(tools, { root, law, files, read, unreadable: kinds.unreadable });
  const elsewhere = chosen === null ? [] : inOtherRepositories(tools, { root, cwd, listed, words: paths }, chosen);
  return { ...opened, ...types, chosen, elsewhere, modules: root };
}

export function loadsRules({ kinds }: Front): boolean {
  return kinds.scripts.size > 0 || [...kinds.reviewers.values()].some((reviewer) => reviewer.companion !== null);
}
