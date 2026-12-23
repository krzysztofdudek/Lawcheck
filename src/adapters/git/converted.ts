import { bytesOfName } from '../../core/text/names.js';
import { outputText, splitZ } from './git.js';
import type { Git } from './git.js';
import { onIndexCopy } from './index-copy.js';

const ASKED = ['filter', 'ident', 'working-tree-encoding'];
const NOT_GIVEN = new Set(['unspecified', 'unset', '']);

// The names of the filters among keys such as filter.lfs.clean.
export function driversOf(keys: string[]): Set<string> {
  return new Set(keys.map((key) => key.slice('filter.'.length, key.lastIndexOf('.'))));
}

function isConverting(attribute: string, value: string, drivers: Set<string>): boolean {
  if (NOT_GIVEN.has(value)) return false;
  // A clone without Git LFS, as CI often is, still holds pointers in place of the texts.
  return attribute !== 'filter' || value === 'lfs' || drivers.has(value);
}

// git holds the text of such a file in another form than a checkout gives it: a filter such as Git LFS keeps a pointer, ident an unexpanded $Id$, and an encoding other bytes. Lawcheck starts no filter, so it cannot make the text. Line endings are left out: a commit holds them as they are, and both texts are judged by their own.
export function convertedPaths(git: Git, root: string, commit: string, paths: string[]): Set<string> {
  if (paths.length === 0) return new Set();
  const drivers = driversOf(git.filterKeys(root));
  const names = Buffer.concat(paths.flatMap((path) => [bytesOfName(path), Buffer.from([0])]));
  const converted = new Set<string>();
  // The attributes of today and those of the commit can differ, and either may say that the bytes are not the text.
  for (const source of [[], [`--source=${commit}`]]) {
    const result = git.run(root, ['check-attr', '-z', '--stdin', ...source, ...ASKED], {}, names);
    // git before 2.40 reads no attributes of a commit. They are those of today unless the change edits them.
    if (result.status !== 0) return changesAttributes(git, root, commit) ? new Set(paths) : converted;
    const fields = outputText(result.stdout).split('\0');
    paths.forEach((path, at) => {
      const first = at * ASKED.length;
      const isOne = ASKED.some((attribute, i) => isConverting(attribute, fields[(first + i) * 3 + 2] ?? '', drivers));
      if (isOne) converted.add(path);
    });
  }
  return converted;
}

function changesAttributes(git: Git, root: string, commit: string): boolean {
  const args = ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '-z', '--name-only', '--no-renames', commit, '--'];
  const changed = onIndexCopy(git, root, true, (env) => git.run(root, args, env));
  return changed.status !== 0 || splitZ(changed.stdout).some((path) => path.split('/').at(-1) === '.gitattributes');
}
