import { existsSync } from 'node:fs';
import { sep } from 'node:path';
import { entriesZ, outputText } from './git.js';
import type { Git } from './git.js';

export interface TrackedLink {
  name: string;
  bytes: Buffer;
}

const LINK = '120000 ';
const SUBMODULE = '160000 ';

// Every link git tracks under the root and in its checked-out submodules, by its bytes: a name with a line break or bytes that are not UTF-8 is a link like any other. Each submodule is listed in its own folder, since git 2.34 refuses --recurse-submodules with --stage.
export function trackedLinks(git: Git, root: string): TrackedLink[] {
  return linksBelow(git, Buffer.from(root), Buffer.alloc(0));
}

function linksBelow(git: Git, dir: Buffer, prefix: Buffer): TrackedLink[] {
  const listed = git.output(dir.toString('utf8'), ['ls-files', '-z', '--stage']);
  return entriesZ(listed).flatMap((entry) => {
    const tab = entry.indexOf(9);
    if (tab < 0) return [];
    const mode = entry.subarray(0, 7).toString('latin1');
    const path = entry.subarray(tab + 1);
    if (mode === LINK) {
      const bytes = Buffer.concat([prefix, path]);
      return [{ name: outputText(bytes), bytes }];
    }
    if (mode !== SUBMODULE) return [];
    const sub = Buffer.concat([dir, Buffer.from(sep), path]);
    const isOpen = existsSync(Buffer.concat([sub, Buffer.from(sep + '.git')]));
    return isOpen ? linksBelow(git, sub, Buffer.concat([prefix, path, Buffer.from('/')])) : [];
  });
}
