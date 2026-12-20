import { lstatSync } from 'node:fs';
import { onDisk } from '../../core/text/names.js';
import { comparePaths } from '../../core/text/order.js';

export interface Nested {
  dir: string;
  submodule: boolean;
}

// A submodule is listed as its directory, and an untracked repository inside the work tree as its directory with a trailing slash; git lists no file of either.
export function nestedRepositories(root: string, listed: Set<string>): Nested[] {
  const out: Nested[] = [];
  for (const path of listed) {
    const dir = path.endsWith('/') ? path.slice(0, -1) : path;
    try {
      if (lstatSync(onDisk(root, dir)).isDirectory()) out.push({ dir, submodule: !path.endsWith('/') });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'ENAMETOOLONG') throw error;
    }
  }
  return out.sort((a, b) => comparePaths(a.dir, b.dir));
}

export function repositoryHolding(root: string, path: string, listed: Set<string>): Nested | null {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/');
    if (listed.has(dir) || listed.has(`${dir}/`)) {
      const directory = isDirectory(root, dir);
      if (directory === null) return null;
      if (directory) return { dir, submodule: listed.has(dir) };
    }
    if (isDirectory(root, `${dir}/.git`) !== null) return { dir, submodule: false };
  }
  return null;
}

function isDirectory(root: string, path: string): boolean | null {
  try {
    return lstatSync(onDisk(root, path)).isDirectory();
  } catch {
    // null tells the callers that nothing stands at the path, which is neither a folder nor a file.
    return null;
  }
}

export function nestedReason(nested: Nested): string {
  return `it lies in ${nested.dir}, ${nested.submodule ? 'a submodule' : 'a repository of its own'}, which Lawcheck does not look into`;
}
