import type { HooksSetting } from '../../core/doors/git.js';
import { failure, firstPrinted, outputText } from './git.js';
import type { Git, GitResult } from './git.js';

const OWN = ['local', 'worktree'];

function outputLine(result: GitResult): string {
  return outputText(result.stdout).replace(/\r?\n$/, '');
}

export function hooksSetting(git: Git, root: string): HooksSetting | null {
  const args = ['config', '--show-scope', '--type=path', '--get', 'core.hooksPath'];
  const result = git.plain(root, args);
  if (result.status === 1) return null;
  if (result.status !== 0) throw failure(args, result);
  const line = outputLine(result);
  const tab = line.indexOf('\t');
  return { value: line.slice(tab + 1), own: OWN.includes(line.slice(0, tab)) };
}

export function hooksFolder(git: Git, root: string): string {
  const args = ['rev-parse', '--git-path', 'hooks'];
  const result = git.plain(root, args);
  if (result.status !== 0) throw failure(args, result);
  return outputLine(result);
}

export function setHooksFolder(git: Git, root: string, folder: string): string | null {
  const result = git.plain(root, ['config', '--local', 'core.hooksPath', folder]);
  return result.status === 0 ? null : firstPrinted(result);
}

export function currentBranch(git: Git, root: string): string | null {
  const result = git.run(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return result.status === 0 ? outputLine(result) : null;
}

export function remoteAddress(git: Git, root: string, remote: string): string | null {
  const result = git.run(root, ['config', '--get', `remote.${remote}.url`]);
  return result.status === 0 ? outputLine(result) : null;
}
