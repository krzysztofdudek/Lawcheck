import { dirname, join, resolve } from 'node:path';
import { mayBeThere, realPath } from '../../adapters/disk/places.js';
import { GitFailed, NoGit } from '../../adapters/git/git.js';
import type { Git } from '../../adapters/git/git.js';
import { gitNext, lawLeftOut } from '../../adapters/git/next-steps.js';
import { listedPaths, showPrefix, workTreeProblem } from '../../adapters/git/questions.js';
import { Stop } from '../../core/report/errors.js';
import { LAW } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';

const GIT_FATAL = 128;

// A folder or a link to nothing at the law's place is a law that cannot be read, which the run then says; taking it for no law sends init and doctor to each other.
export function findRoot(cwd: string): string | null {
  let dir = resolve(cwd);
  for (;;) {
    if (mayBeThere(join(dir, LAW))) return realPath(dir);
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function realFolder(cwd: string): string {
  return realPath(resolve(cwd));
}

export function lawsBelow(git: Git, cwd: string): string[] {
  try {
    return [...listedPaths(git, cwd)].filter((path) => path.endsWith(`/${LAW}`)).map((path) => path.slice(0, -LAW.length - 1)).sort();
  } catch {
    return [];
  }
}

export const WRITE_BY_HAND = 'to govern this folder instead, write .lawcheck/law.yaml here by hand  (lawcheck docs first-law shows how)';

export function belowPart(folders: string[]): string {
  const shown = folders.slice(0, 3).join(', ') + (folders.length > 3 ? `, and ${folders.length - 3} more` : '');
  return `; the laws below it are in ${shown}`;
}

export function notInitialized(git: Git, cwd?: string): ErrorItem {
  const below = cwd === undefined ? [] : lawsBelow(git, cwd);
  const message = `no ${LAW} in this directory or any above it`;
  const none: ErrorItem = { code: 'not-initialized', file: null, line: null, message };
  const left = cwd === undefined ? null : lawLeftOut(git, cwd, LAW);
  if (left !== null) {
    const sparse = `${message}, though git's index lists ${left.path}: the sparse checkout leaves it out of the work tree`;
    return { ...none, message: sparse, next: left.next, command: left.command };
  }
  if (below.length === 0) return none;
  return { ...none, message: message + belowPart(below), next: `cd ${below[0]}, where a law is, then run lawcheck check` };
}

export function locate(git: Git, cwd: string): string {
  const root = findRoot(cwd);
  if (root === null) throw new Stop([notInitialized(git, cwd)]);
  return root;
}

export function requireGit(git: Git, root: string): void {
  const problem = workTreeProblem(git, root);
  if (problem !== null) throw new Stop([noGit(root, problem)]);
}

export function noGit(dir: string, problem: string): ErrorItem {
  const fix = gitNext(dir, problem);
  return { code: 'no-git', file: null, line: null, message: problem, ...(fix === undefined ? {} : fix) };
}

// What stands in the way of a work tree, the lack of a git to ask included, or null where nothing does.
export function workTreeFault(git: Git, dir: string): ErrorItem | null {
  let problem: string | null;
  try {
    problem = workTreeProblem(git, dir);
  } catch (error) {
    if (!(error instanceof NoGit)) throw error;
    problem = error.message;
  }
  return problem === null ? null : noGit(dir, problem);
}

// The path of the folder below the top of its work tree, with a slash at its end, or nothing at the top.
export function belowTop(git: Git, dir: string): string {
  return showPrefix(git, dir);
}

// git's own exit for a repository it cannot read, as with a corrupt index; any other exit of git is a call Lawcheck got wrong.
export function damagedRepository(error: unknown): ErrorItem | null {
  if (!(error instanceof GitFailed) || error.status !== GIT_FATAL) return null;
  const printed = error.printed === '' ? 'git ended with its fatal exit' : error.printed;
  const next = 'repair the repository, so that git status works here, then run lawcheck check';
  return { code: 'no-git', file: null, line: null, message: `git cannot read this repository: ${printed}`, next };
}
