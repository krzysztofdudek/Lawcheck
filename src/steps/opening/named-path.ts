import type { Kind } from '../../core/doors/disk.js';
import { codeOf, Stop, usage } from '../../core/report/errors.js';
import { cannotExist } from '../../core/text/names.js';
import type { RunTools } from './run-tools.js';
import { fromCwd } from './targets.js';
import { present } from '../../core/text/present.js';

type Doors = Pick<RunTools, 'git' | 'disk' | 'machine'>;

export interface PathNamed {
  tools: Doors;
  root: string;
  cwd: string;
  listed: Set<string>;
  word: string;
}

function tooLong(word: string): Stop {
  return usage(`the path '${word}' cannot exist here: it is longer than this system allows for a name or a path`);
}

// A file system that ignores case finds SRC/core/price.ts at src/core/price.ts, which git lists under that spelling alone; the answer is about the file git lists.
function spelledAsListed({ disk }: Doors, root: string, path: string, listed: Set<string>): string {
  if (listed.has(path)) return path;
  const named = disk.identityOf(root, path);
  if (named === null) return path;
  const lower = path.toLowerCase();
  const same = [...listed].filter((other) => other.toLowerCase() === lower && disk.identityOf(root, other) === named);
  return same.length === 1 ? present(same[0]) : path;
}

export function namedPath({ tools, root, cwd, listed, word }: PathNamed): string {
  const given = fromCwd(tools.disk, root, cwd, word);
  if (cannotExist(root, given, tools.machine.platform)) throw tooLong(word);
  return spelledAsListed(tools, root, given, listed);
}

export function kindOfNamed(disk: Doors['disk'], root: string, path: string, word: string): Kind | null {
  try {
    return disk.kindAt(root, path);
  } catch (error) {
    if (codeOf(error) === 'ENAMETOOLONG') throw tooLong(word);
    throw error;
  }
}

export function isBehindLink(disk: Doors['disk'], root: string, path: string): boolean {
  const parts = path.split('/');
  return parts.some((_, at) => at > 0 && disk.isLink(root, parts.slice(0, at).join('/')));
}

export function otherRepositoryReason(git: Doors['git'], root: string, path: string, listed: Set<string>): string | null {
  const nested = git.repositoryHolding(root, path, listed);
  return nested === null ? null : git.nestedReason(nested);
}

export function isIgnoredByGit(git: Doors['git'], root: string, path: string): boolean {
  return git.ignoresPath(root, path);
}
