import { thenCheck } from '../../core/report/next-steps.js';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { nameOf } from '../../core/text/names.js';
import { outputText } from './git.js';
import type { Git } from './git.js';

export interface LeftOut {
  path: string;
  next: string;
  command: string;
}

export function lawLeftOut(git: Git, cwd: string, law: string): LeftOut | null {
  try {
    for (let at = resolve(cwd); ; at = dirname(at)) {
      const entry = firstEntry(git, at, law);
      if (entry !== null) return entry.startsWith('S ') ? sparseLaw(git, resolve(cwd), entry.slice(2)) : null;
      if (existsSync(join(at, '.git')) || dirname(at) === at) return null;
    }
  } catch {
    // This only sharpens a next step; when git cannot tell, the plain step stands.
    return null;
  }
}

// The entry git ls-files -t prints: a tag, S for a path the sparse checkout leaves out, a space and the path.
function firstEntry(git: Git, at: string, law: string): string | null {
  const listed = git.run(at, ['ls-files', '-z', '-t', '--full-name', '--', law]);
  const end = listed.stdout.indexOf(0);
  return listed.status === 0 && end > 2 ? nameOf(listed.stdout.subarray(0, end)) : null;
}

function sparseLaw(git: Git, cwd: string, path: string): LeftOut {
  // Below the top, git sparse-checkout refuses a path in no-cone mode and reads it from the folder in cone mode.
  const up = outputText(git.run(cwd, ['rev-parse', '--show-cdup']).stdout).trim().replace(/\/$/, '');
  const command = `git ${up === '' ? '' : `-C ${quoted(up)} `}sparse-checkout add ${quoted(path.slice(0, path.lastIndexOf('/')))}`;
  return { path, command, next: thenCheck(`let the sparse checkout take the folder of the law: ${command}`) };
}

function quoted(path: string): string {
  return /^[\w@%+=:,./\\-]+$/.test(path) ? path : `'${path.replace(/'/g, `'\\''`)}'`;
}

function repositoryAbove(dir: string): string | null {
  for (let at = resolve(dir); ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return at;
    if (dirname(at) === at) return null;
  }
}

export interface Fetch {
  remote: string;
  branch: string;
  shallow: boolean;
}

// The fetch of one branch, for a base that a CI variable or a flag may have named. It is printed only when git accepts both refs and a POSIX shell reads it as one git fetch: a name with a character that the output escapes, or a remote that git would read as an option, gives none.
export function fetchCommand(git: Git, root: string, { remote, branch, shallow }: Fetch): string | null {
  if (remote.startsWith('-') || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(remote + branch)) return null;
  const source = `refs/heads/${branch}`;
  const target = `refs/remotes/${remote}/${branch}`;
  const refused = [source, target].some((ref) => git.run(root, ['check-ref-format', ref]).status !== 0);
  return refused ? null : `git fetch${shallow ? ' --unshallow' : ''} ${quoted(remote)} ${quoted(`+${source}:${target}`)}`;
}

// What git's own sentence asks of the user, where the plain next line of no-git would send them to the work tree they are in. The command is written for a POSIX shell, as docs/ci.md says.
export function gitNext(dir: string, problem: string): { next: string; command?: string } | undefined {
  const dubious = /dubious ownership in repository at '(.*)'\s*$/.exec(problem);
  if (dubious !== null) {
    const command = `git config --global --add safe.directory ${quoted(dubious[1]!)}`;
    return { next: thenCheck(`let git trust the repository: ${command}`), command };
  }
  const repository = /not a git repository/.test(problem) ? repositoryAbove(dir) : null;
  if (repository !== null) return { next: thenCheck(`repair the repository at ${repository}, so that git status works there`) };
  return undefined;
}
