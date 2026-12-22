import { lstatSync } from 'node:fs';
import { bytesOfName, onDisk } from '../../core/text/names.js';
import { comparePaths } from '../../core/text/order.js';
import { failure, firstPrinted, outputText, splitZ } from './git.js';
import type { Git } from './git.js';

export function printedVersion(git: Git, cwd: string): string | null {
  const result = git.run(cwd, ['--version']);
  return result.status === 0 ? outputText(result.stdout) : null;
}

export function workTreeProblem(git: Git, root: string): string | null {
  const result = git.run(root, ['rev-parse', '--is-inside-work-tree']);
  const word = outputText(result.stdout).trim();
  if (result.status === 0 && word === 'true') return null;
  if (result.status === 0 && word === 'false') return 'git does not see a work tree here: this is a bare repository or the inside of a .git folder, which has no files';
  return `git does not see a work tree here: ${firstPrinted(result)}`;
}

export function workTreeTop(git: Git, root: string): string {
  return outputText(git.output(root, ['rev-parse', '--show-toplevel'])).replace(/\r?\n$/, '');
}

export function showPrefix(git: Git, dir: string): string {
  return outputText(git.output(dir, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
}

export function listedPaths(git: Git, root: string): Set<string> {
  return new Set(splitZ(git.output(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])));
}

export function listFiles(root: string, listed: Set<string>): string[] {
  const files: string[] = [];
  for (const path of listed) {
    try {
      if (lstatSync(onDisk(root, path)).isFile()) files.push(path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // A path git lists below a folder that cannot be searched may be a file; reading it later names it as unreadable when a type takes it.
      if (code === 'EACCES' || code === 'EPERM') files.push(path);
      else if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
    }
  }
  return files.sort(comparePaths);
}

export function ignoresPath(git: Git, root: string, path: string): boolean {
  const name = Buffer.concat([bytesOfName(path), Buffer.from([0])]);
  return yes(git, root, ['check-ignore', '-q', '--no-index', '--stdin', '-z'], name);
}

// The path is a pathspec here, in which git reads * and ? as wildcards; the paths asked about are the settings files of .lawcheck/, which hold neither. --literal-pathspecs would end git with a failure where the environment sets GIT_GLOB_PATHSPECS, and a tracked file would count as untracked.
export function isTracked(git: Git, root: string, path: string): boolean {
  return git.run(root, ['ls-files', '--error-unmatch', '--', path]).status === 0;
}

export function hasHead(git: Git, root: string): boolean {
  return yes(git, root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
}

// git answers such a question by its status alone: 0 for yes and 1 for no.
function yes(git: Git, root: string, args: string[], input?: Buffer): boolean {
  const result = git.run(root, args, {}, input);
  if (result.status > 1) throw failure(args, result);
  return result.status === 0;
}

// A git that finds nothing to name ends with status 1.
function nameOrNull(git: Git, root: string, args: string[]): string | null {
  const result = git.run(root, args);
  if (result.status > 1) throw failure(args, result);
  return result.status === 0 ? outputText(result.stdout).trim() : null;
}

export function defaultBase(git: Git, root: string): string | null {
  return nameOrNull(git, root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
}

export function mergeBase(git: Git, root: string, commit: string): string | null {
  return nameOrNull(git, root, ['merge-base', 'HEAD', commit]);
}

export function resolveCommit(git: Git, root: string, base: string): string | null {
  const result = git.run(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${base}^{commit}`]);
  const commit = outputText(result.stdout).trim();
  // A base such as ^main names a commit to leave out, which git prints with its ^ and merge-base refuses.
  return result.status === 0 && /^[0-9a-f]+$/.test(commit) ? commit : null;
}

export function remoteNames(git: Git, root: string): string[] {
  const result = git.run(root, ['remote']);
  return result.status === 0 ? outputText(result.stdout).split(/\r?\n/).filter((name) => name !== '') : [];
}

// A clone made with --single-branch or --depth fetches one branch; its fetch lines name no refs/heads/*.
export function fetchesEveryBranch(git: Git, root: string, remote: string): boolean {
  const result = git.run(root, ['config', '--get-all', `remote.${remote}.fetch`]);
  return result.status !== 0 || outputText(result.stdout).split(/\r?\n/).some((line) => line.includes('refs/heads/*'));
}

export function isShallow(git: Git, root: string): boolean {
  const result = git.run(root, ['rev-parse', '--is-shallow-repository']);
  return result.status === 0 && outputText(result.stdout).trim() === 'true';
}
