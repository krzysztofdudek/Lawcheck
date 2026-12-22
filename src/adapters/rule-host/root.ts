import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { packageDir } from '../own-files/package.js';

// Node's permission model reads a * in --allow-fs-read as a wildcard over everything after it, and refuses to import a module whose file URL holds an encoded backslash.
export function runnerProblem(root: string): string | null {
  for (const [what, path] of [['the root', root], ["Lawcheck's folder", packageDir()]] as const) {
    if (path.includes('*')) return `${what} ${path} holds a *, which the runner of script rules reads as a wildcard, so a rule could read the folders beside it`;
    if (sep === '/' && path.includes('\\')) return `${what} ${path} holds a backslash, and the runner of script rules cannot load a rule from such a path`;
  }
  return null;
}

function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
}

function nativePath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    // A path that does not resolve is compared as written.
    return path;
  }
}

// Node's permission model follows a link, so a tracked link that leads out of the work tree would let a rule read where it leads.
export function linksOut(root: string, top: string, links: { name: string; bytes: Buffer }[]): { path: string; target: string }[] {
  const tree = nativePath(top);
  const own = nativePath(packageDir());
  const out: { path: string; target: string }[] = [];
  for (const link of links) {
    let target: string;
    try {
      // The native call takes the name as bytes; the other one decodes it first and loses a name that is not UTF-8.
      target = realpathSync.native(Buffer.concat([Buffer.from(root + sep), link.bytes]));
    } catch {
      // A link that leads nowhere lets a rule read nothing outside the tree.
      continue;
    }
    if (!isInside(target, tree) && !isInside(target, own)) out.push({ path: link.name, target });
  }
  return out;
}
