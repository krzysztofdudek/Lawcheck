import { thenCheck } from '../../core/report/next-steps.js';
import { dirname, join, resolve } from 'node:path';
import type { DiskDoor } from '../../core/doors/disk.js';
import { GitFailed, NoGit } from '../../core/doors/git.js';
import type { GitDoor } from '../../core/doors/git.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { LAW } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import type { RunTools } from './run-tools.js';

const GIT_FATAL = 128;

// A folder or a link to nothing at the law's place is a law that cannot be read, which the run then says; taking it for no law sends init and doctor to each other.
export function findRoot(disk: DiskDoor, cwd: string): string | null {
  let dir = resolve(cwd);
  for (;;) {
    if (disk.mayBeThere(join(dir, LAW))) return disk.realPath(dir);
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function realFolder(disk: DiskDoor, cwd: string): string {
  return disk.realPath(resolve(cwd));
}

export function lawsBelow(git: GitDoor, cwd: string): string[] {
  try {
    return [...git.listedPaths(cwd)].filter((path) => path.endsWith(`/${LAW}`)).map((path) => path.slice(0, -LAW.length - 1)).sort();
  } catch {
    // The laws below only help a message, so a git that cannot list them leaves the list empty.
    return [];
  }
}

export const WRITE_BY_HAND = 'to govern this folder instead, write .lawcheck/law.yaml here by hand  (lawcheck docs first-law shows how)';

export function belowPart(folders: string[]): string {
  const shown = folders.slice(0, 3).join(', ') + (folders.length > 3 ? `, and ${folders.length - 3} more` : '');
  return `; the laws below it are in ${shown}`;
}

export function notInitialized(git: GitDoor, cwd?: string): ErrorItem {
  const below = cwd === undefined ? [] : lawsBelow(git, cwd);
  const message = `no ${LAW} in this directory or any above it`;
  const left = cwd === undefined ? null : git.lawLeftOut(cwd, LAW);
  if (left !== null) {
    const sparse = `${message}, though git's index lists ${left.path}: the sparse checkout leaves it out of the work tree`;
    return errorItem('not-initialized', sparse, { next: left.next, command: left.command });
  }
  if (below.length === 0) return errorItem('not-initialized', message);
  return errorItem('not-initialized', message + belowPart(below), { next: thenCheck(`cd ${below[0]}, where a law is`) });
}

export function locate({ git, disk }: Pick<RunTools, 'git' | 'disk'>, cwd: string): string {
  const root = findRoot(disk, cwd);
  if (root === null) throw new Stop([notInitialized(git, cwd)]);
  return root;
}

export function requireGit(git: GitDoor, root: string): void {
  const problem = git.workTreeProblem(root);
  if (problem !== null) throw new Stop([noGit(git, root, problem)]);
}

export function noGit(git: GitDoor, dir: string, problem: string): ErrorItem {
  const fix = git.gitNext(dir, problem);
  return errorItem('no-git', problem, fix);
}

export function workTreeFault(git: GitDoor, dir: string): ErrorItem | null {
  let problem: string | null;
  try {
    problem = git.workTreeProblem(dir);
  } catch (error) {
    if (!(error instanceof NoGit)) throw error;
    problem = error.message;
  }
  return problem === null ? null : noGit(git, dir, problem);
}

export function belowTop(git: GitDoor, dir: string): string {
  return git.showPrefix(dir);
}

// git's own exit for a repository it cannot read, as with a corrupt index; any other exit of git is a call Lawcheck got wrong.
export function damagedRepository(error: unknown): ErrorItem | null {
  if (!(error instanceof GitFailed) || error.status !== GIT_FATAL) return null;
  const printed = error.printed === '' ? 'git ended with its fatal exit' : error.printed;
  const next = thenCheck('repair the repository, so that git status works here');
  return errorItem('no-git', `git cannot read this repository: ${printed}`, { next });
}
