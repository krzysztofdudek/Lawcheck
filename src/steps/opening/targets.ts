import { isAbsolute, relative, resolve, sep } from 'node:path';
import { isFolder, realPath } from '../../adapters/disk/places.js';
import { nestedReason, repositoryHolding } from '../../adapters/git/nested.js';
import { compileList, patternProblem } from '../../core/law/glob.js';
import { usage } from '../../core/report/errors.js';
import { canonicalName, onDisk } from '../../core/text/names.js';
import { comparePaths } from '../../core/text/order.js';

function repoPath(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

export function fromCwd(root: string, cwd: string, word: string): string {
  if (word === '') throw usage('an empty path names no file');
  const path = repoPath(root, resolve(realPath(resolve(cwd)), word));
  if (path === '..' || path.startsWith('../') || isAbsolute(path)) throw usage(`the path '${word}' lies outside the root of the law`);
  return path === '' ? '.' : canonicalName(path);
}

export function isPattern(word: string): boolean {
  return /[*?{]/.test(word);
}

export interface Typed {
  root: string;
  cwd: string;
  files: string[];
}

export function isListedFile({ root, cwd, files }: Typed, word: string): boolean {
  try {
    return files.includes(fromCwd(root, cwd, word));
  } catch {
    // A word that names no path below the root is no listed file, and is read as a pattern.
    return false;
  }
}

export function isNamedFolder({ root, cwd, files }: Typed, word: string): boolean {
  const path = fromCwd(root, cwd, word);
  return !files.includes(path) && (path === '.' || isFolder(onDisk(root, path)));
}

export interface Choice extends Typed {
  binary: (path: string) => boolean;
  lenient?: boolean;
  listed?: Set<string>;
}

const NO_MATCH = 'matches no file';

type Picked = { files: string[] } | { none: string };

function picked(files: string[]): Picked {
  return files.length === 0 ? { none: NO_MATCH } : { files };
}

function byPattern({ root, cwd, files, binary }: Choice, word: string): Picked {
  const problem = patternProblem(word);
  if (problem !== null) throw usage(`the pattern '${word}' ${problem}`);
  const here = repoPath(root, realPath(resolve(cwd)));
  const matches = compileList([here === '' ? word : `${here}/${word}`]);
  return picked(files.filter((file) => matches(file) && !binary(file)));
}

function byPath({ root, cwd, files, binary, listed = new Set() }: Choice, word: string): Picked {
  const path = fromCwd(root, cwd, word);
  if (files.includes(path)) return binary(path) ? { none: 'it is binary' } : { files: [path] };
  if (path === '.' || isFolder(onDisk(root, path))) {
    return picked(files.filter((file) => (path === '.' || file.startsWith(`${path}/`)) && !binary(file)));
  }
  const nested = repositoryHolding(root, path, listed);
  return { none: nested === null ? 'git ignores it or it does not exist' : nestedReason(nested) };
}

export function selectTargets(choice: Choice, words: string[]): string[] {
  const chosen = new Set<string>();
  for (const word of words) {
    const found = isPattern(word) && !isListedFile(choice, word) ? byPattern(choice, word) : byPath(choice, word);
    if ('files' in found) for (const file of found.files) chosen.add(file);
    else if (choice.lenient !== true) {
      throw usage(found.none === NO_MATCH ? `the target '${word}' matches no file` : `the target '${word}' selects no file: ${found.none}`);
    }
  }
  return [...chosen].sort(comparePaths);
}
