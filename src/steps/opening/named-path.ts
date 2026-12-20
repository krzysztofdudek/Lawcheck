import { identityOf, isLink, kindAt } from '../../adapters/disk/places.js';
import type { Kind } from '../../adapters/disk/places.js';
import type { Git } from '../../adapters/git/git.js';
import { nestedReason, repositoryHolding } from '../../adapters/git/nested.js';
import { ignoresPath } from '../../adapters/git/questions.js';
import { Stop, usage } from '../../core/report/errors.js';
import { cannotExist } from '../../core/text/names.js';
import { fromCwd } from './targets.js';

export interface PathNamed {
  root: string;
  cwd: string;
  listed: Set<string>;
  word: string;
}

function tooLong(word: string): Stop {
  return usage(`the path '${word}' cannot exist here: it is longer than this system allows for a name or a path`);
}

// A file system that ignores case finds SRC/core/price.ts at src/core/price.ts, which git lists under that spelling alone; the answer is about the file git lists.
function spelledAsListed(root: string, path: string, listed: Set<string>): string {
  if (listed.has(path)) return path;
  const named = identityOf(root, path);
  if (named === null) return path;
  const lower = path.toLowerCase();
  const same = [...listed].filter((other) => other.toLowerCase() === lower && identityOf(root, other) === named);
  return same.length === 1 ? same[0]! : path;
}

export function namedPath({ root, cwd, listed, word }: PathNamed): string {
  const given = fromCwd(root, cwd, word);
  if (cannotExist(root, given, process.platform)) throw tooLong(word);
  return spelledAsListed(root, given, listed);
}

// What lies at a path the user named, or null when nothing does.
export function kindOfNamed(root: string, path: string, word: string): Kind | null {
  try {
    return kindAt(root, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENAMETOOLONG') throw tooLong(word);
    throw error;
  }
}

export function isBehindLink(root: string, path: string): boolean {
  const parts = path.split('/');
  return parts.some((_, at) => at > 0 && isLink(root, parts.slice(0, at).join('/')));
}

// Why Lawcheck does not look at a path that another repository holds, or null.
export function otherRepositoryReason(root: string, path: string, listed: Set<string>): string | null {
  const nested = repositoryHolding(root, path, listed);
  return nested === null ? null : nestedReason(nested);
}

export function isIgnoredByGit(git: Git, root: string, path: string): boolean {
  return ignoresPath(git, root, path);
}
