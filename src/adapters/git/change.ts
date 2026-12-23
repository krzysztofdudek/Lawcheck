import { copyFileSync, existsSync, lstatSync, statSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bytesOfName, nameOf, onDisk, quotedLine } from '../../core/text/names.js';
import type { Env } from '../processes/find-program.js';
import { driversOf } from './converted.js';
import { entriesZ, outputText, splitZ } from './git.js';
import type { Git } from './git.js';
import { showPrefix } from './questions.js';

const DAY_S = 86_400;

// git diff writes the index again when the times of its files no longer match it, whatever GIT_OPTIONAL_LOCKS says, so the change is read through a copy of the index. A copy that keeps the index's modification time, cut to the whole second, lets git read a file changed in the second the index was written by its content; on a copy with a fresh time git trusts a same-size edit of that second as unchanged.
function onIndexCopy<T>(git: Git, root: string, keepTime: boolean, read: (env: Env) => T): T {
  const printed = git.output(root, ['rev-parse', '--git-path', 'index']);
  const index = resolve(root, outputText(printed).replace(/\r?\n$/, ''));
  if (!existsSync(index)) return read({});
  let folder: string;
  try {
    folder = git.lifetime.guardedFolder('lawcheck-index-');
  } catch {
    // Without a temporary folder the diff reads the index itself: the change is the same, and git may write the index again with fresh times.
    return read({});
  }
  try {
    const copy = copyOfIndex(index, folder, keepTime);
    return read(copy === null ? {} : { GIT_INDEX_FILE: copy });
  } finally {
    git.lifetime.releaseFolder(folder);
  }
}

function copyOfIndex(index: string, folder: string, keepTime: boolean): string | null {
  const copy = join(folder, 'index');
  try {
    const { atimeMs, mtimeMs } = statSync(index);
    copyFileSync(index, copy);
    const time = keepTime ? Math.floor(mtimeMs / 1000) : Math.floor(Math.max(Date.now(), mtimeMs) / 1000) + DAY_S;
    utimesSync(copy, atimeMs / 1000, time);
    return copy;
  } catch {
    // Without the copy the diff reads the index itself, which gives the same change.
    return null;
  }
}

export function changedPaths(git: Git, root: string, base: string): string[] {
  const diffArgs = ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '-z', '--name-only', '--no-renames', '--relative', base, '--'];
  const changed = splitZ(onIndexCopy(git, root, true, (env) => git.output(root, diffArgs, env)));
  const others = splitZ(git.output(root, ['ls-files', '-z', '--others', '--exclude-standard']));
  return [...byTimeWhenFiltered(git, root, diffArgs, changed), ...others, ...hiddenEdits(git, root, base)];
}

// git runs no clean filter for Lawcheck, so it hashes a file of Git LFS or another filter as its bytes on disk, which are not the bytes it stores; read by its content because it is not older than the index, as after a checkout, such a file would count as changed. It counts as changed only when its time or size differs from the index, as the diff on a copy dated a day ahead finds: a copy with a fresh time is still in the second of a checkout that just ended, and git would read the file by its content again.
function byTimeWhenFiltered(git: Git, root: string, diffArgs: string[], listed: string[]): string[] {
  if (listed.length === 0) return listed;
  const drivers = driversOf(git.filterKeys(root).filter((key) => !key.endsWith('.smudge')));
  if (drivers.size === 0) return listed;
  const names = Buffer.concat(listed.flatMap((path) => [bytesOfName(path), Buffer.from([0])]));
  const fields = git.output(root, ['check-attr', '-z', '--stdin', 'filter'], {}, names).toString('utf8').split('\0');
  const filtered = listed.map((_, i) => drivers.has(fields[i * 3 + 2] ?? ''));
  if (!filtered.includes(true)) return listed;
  const byTime = new Set(splitZ(onIndexCopy(git, root, false, (env) => git.output(root, diffArgs, env))));
  return listed.filter((path, i) => !filtered[i] || byTime.has(path));
}

// git ls-files -v prints a lower-case letter before a file marked assume-unchanged and S before one marked skip-worktree.
function isMarked(entry: Buffer): boolean {
  const tag = entry[0]!;
  return entry.length > 2 && ((tag >= 0x61 && tag <= 0x7a) || tag === 0x53);
}

// The paths of the index that git does not look for on the disk. One that is not there was left out, as by a sparse checkout, and not deleted.
export function markedPaths(git: Git, root: string): Set<string> {
  const listed = entriesZ(git.output(root, ['ls-files', '-v', '-z']));
  return new Set(listed.filter(isMarked).map((entry) => nameOf(entry.subarray(2))));
}

function isFile(root: string, name: Buffer): boolean {
  try {
    return lstatSync(onDisk(root, nameOf(name))).isFile();
  } catch {
    // A marked file that is gone is the index's business; git's diff shows a deletion only when the index changed.
    return false;
  }
}

// git's diff trusts the index for a file marked assume-unchanged or skip-worktree (a sparse checkout sets the second), so an edit of one on disk is found by its content.
function hiddenEdits(git: Git, root: string, base: string): string[] {
  const listed = entriesZ(git.output(root, ['ls-files', '-v', '-z']));
  const marked = listed.filter(isMarked).map((entry) => entry.subarray(2)).filter((name) => isFile(root, name));
  if (marked.length === 0) return [];
  const prefix = showPrefix(git, root);
  const lines = Buffer.concat(marked.map((name) => quotedLine(prefix, name)));
  const ids = git.output(root, ['hash-object', '--stdin-paths'], {}, lines).toString('utf8').split('\n');
  const inBase = idsIn(git, root, base);
  return marked.map((name) => nameOf(name)).filter((name, i) => inBase.get(name) !== ids[i]);
}

function idsIn(git: Git, root: string, base: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const entry of splitZ(git.output(root, ['ls-tree', '-r', '-z', base]))) {
    const tab = entry.indexOf('\t');
    ids.set(entry.slice(tab + 1), entry.slice(0, tab).split(' ')[2]!);
  }
  return ids;
}
