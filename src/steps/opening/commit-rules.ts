import { thenCheck } from '../../core/report/next-steps.js';
import { join } from 'node:path';
import type { FolderCopy } from '../../core/doors/disk.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { LOCAL, LOCAL_CONFIG, RULES_DIR } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { count } from '../../core/text/numbers.js';
import { comparePaths } from '../../core/text/order.js';
import type { LawAt } from './commit-law.js';
import type { RunTools } from './run-tools.js';
import { present } from '../../core/text/present.js';

type Doors = Pick<RunTools, 'git' | 'disk'>;

const PACKAGE_FOLDERS = ['.lawcheck/node_modules', LOCAL];

// HFS+ skips these code points when it compares names, by Apple's Technical Note TN1150, the same list git skips when it guards .git on macOS.
const HFS_IGNORED = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g;

// Git keeps the case of a path, and a file system that ignores case finds it all the same: macOS finds .lawcheck/node_moduleſ, with a long s, as .lawcheck/node_modules, and only toUpperCase turns that s into an S.
function asFoundOnDisk(path: string): string {
  return path.replace(HFS_IGNORED, '').toUpperCase().toLowerCase();
}

function packagesError(ref: string, folder: string, paths: string[]): ErrorItem {
  const [first, ...rest] = paths.sort(comparePaths);
  const more = rest.length === 0 ? '' : `, and ${count(rest.length)} more file${rest.length === 1 ? '' : 's'} there`;
  const message = `git lists this file in ${folder}${more}, and a package that a rule of '${ref}' imports cannot come from the change`;
  const next = `take ${folder} out of git, such as with git rm -r --cached ${folder}, and name it in .gitignore`;
  return errorItem('law-from-packages', message, { file: present(first), next });
}

// A rule loaded from the copy in .lawcheck/.local finds a package it imports by name in the node_modules folders above that copy, so the change may hold none of them.
export function packagesOfChange(listed: Iterable<string>, ref: string): void {
  const known = (folder: string) => PACKAGE_FOLDERS.indexOf(asFoundOnDisk(folder));
  const found = new Map<string, string[]>();
  for (const path of listed) {
    const folder = path.split('/').slice(0, 2).join('/');
    if (known(folder) >= 0) found.set(folder, [...(found.get(folder) ?? []), path]);
  }
  const folders = [...found.keys()].sort((a, b) => known(a) - known(b) || comparePaths(a, b));
  if (folders.length > 0) throw new Stop(folders.map((folder) => packagesError(ref, folder, present(found.get(folder)))));
}

const FROM_CHANGE = 'and the settings of one machine cannot come from the change';

function localConfigError(file: string, message: string, next: string): Stop {
  return new Stop([errorItem('config-invalid', `${message}, ${FROM_CHANGE}`, { file, next: thenCheck(`ask the user to ${next}`) })]);
}

// Under --law-from, config.local.yaml is this machine's and stands over the commit's config.yaml, so the change may bring none. The one git tracks under its own name is refused wherever the config is read. Git also lists a submodule or a link at .lawcheck as one path and tracks no file inside it.
export function localConfigOfChange({ git, disk }: Doors, root: string, listed: Iterable<string>): void {
  const isTracked = (path: string) => git.run(root, ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', path]).status === 0;
  for (const path of listed) {
    const name = asFoundOnDisk(path);
    if (name === '.lawcheck' && disk.isThere(join(root, LOCAL_CONFIG))) {
      const message = `this file lies in ${path}, which git lists as a link or a repository of its own`;
      throw localConfigError(LOCAL_CONFIG, message, `remove ${LOCAL_CONFIG}, or to make .lawcheck a folder of this repository`);
    }
    if (name === LOCAL_CONFIG && path !== LOCAL_CONFIG && isTracked(path)) {
      const message = `git tracks this file, which a file system that ignores case reads as ${LOCAL_CONFIG}`;
      throw localConfigError(path, message, `take ${path} out of git, such as with git rm --cached ${path}`);
    }
  }
}

const SAFE_PART = /^(?!\.{1,2}$)[^/\\]+$/;

// A rule is loaded from a copy of the commit's .lawcheck/rules/ below the root, where the runner may read, so its imports of ./lib/ find the commit's helpers. The copy holds a .gitignore of its own, so git never lists it, and the guard removes it if the tool is killed.
// Node resolves an import whose name is the name of the nearest package.json through that file's exports, and one that starts with # through its imports, before any node_modules, so the copy holds the commit's package.json, or an empty one, and its .lawcheck/package.json, and the work tree's are never the nearest.
export function writeRules(disk: Doors['disk'], root: string, at: LawAt): FolderCopy {
  const files: [string, Uint8Array | string][] = [
    ['.gitignore', '*\n'],
    ['package.json', at.manifests.get('package.json') ?? '{}\n'],
  ];
  const own = at.manifests.get('.lawcheck/package.json');
  if (own !== undefined) files.push(['.lawcheck/package.json', own]);
  for (const [path, bytes] of at.files) {
    if (bytes !== null && path.startsWith(RULES_DIR) && path.split('/').every((part) => SAFE_PART.test(part))) files.push([path, bytes]);
  }
  return disk.writeCopy(root, files);
}
