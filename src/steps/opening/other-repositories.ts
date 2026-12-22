import type { GitDoor } from '../../core/doors/git.js';
import { compilePattern } from '../../core/law/glob.js';
import type { Law } from '../../core/law/law.js';
import type { RunTools } from './run-tools.js';
import { fromCwd } from './targets.js';

type Doors = Pick<RunTools, 'git' | 'disk'>;

export interface NamedPaths {
  root: string;
  cwd: string;
  words: string[];
  listed: Set<string>;
}

// A named path below a submodule or a repository of its own selects nothing, and the note says why rather than a bare count of 0.
export function inOtherRepositories({ git, disk }: Doors, { root, cwd, words, listed }: NamedPaths, chosen: string[]): string[] {
  const notes: string[] = [];
  for (const word of words) {
    let path: string;
    try {
      path = fromCwd(disk, root, cwd, word);
    } catch {
      // A word that names no path below the root lies in no other repository; the choice of files names it.
      continue;
    }
    const nested = git.repositoryHolding(root, path, listed);
    if (nested !== null && !chosen.includes(path)) notes.push(`note: ${path} ${git.nestedReason(nested).replace(/^it /, '')}`);
  }
  return notes;
}

// A type whose paths reach into a submodule or a repository of its own judges none of its files, and saying so is the one sign of it.
export function unseenRepositories(git: GitDoor, root: string, listed: Set<string>, law: Law): string | null {
  const plain = law.types.flatMap((type) => type.paths.filter((pattern) => !pattern.startsWith('!'))).map(compilePattern);
  const reached = git.nestedRepositories(root, listed).filter(({ dir }) => plain.some((pattern) => pattern.reaches(`${dir}/`)));
  if (reached.length === 0) return null;
  const named = reached.slice(0, 3).map(({ dir, submodule }) => `${dir} (${submodule ? 'a submodule' : 'a repository of its own'})`);
  const more = reached.length > 3 ? ` and ${reached.length - 3} more` : '';
  return `note: the paths of a type reach into ${named.join(', ')}${more}; Lawcheck does not look into another repository, so no file there is judged`;
}
