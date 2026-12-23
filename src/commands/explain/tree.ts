import type { DiskDoor } from '../../core/doors/disk.js';
import { usage } from '../../core/report/errors.js';
import { decode, isBinary } from '../../core/text/lines.js';
import type { TreeOfFile } from '../../output/explain-tree.js';
import { isBehindLink, kindOfNamed, namedPath } from '../../steps/opening/named-path.js';
import { configErrors } from '../../steps/opening/configured.js';
import { openRoot } from '../../steps/opening/open-law.js';
import { bytesOf, workFiles } from '../../steps/opening/work-files.js';
import type { CommandContext } from '../../steps/running/command.js';
import { treeOfFile } from '../../steps/running/tree.js';

function requirePlainFile(disk: DiskDoor, root: string, path: string, word: string): void {
  const kind = kindOfNamed(disk, root, path, word);
  if (kind === null) throw usage(`the file '${word}' does not exist, so it has no tree`);
  if (kind === 'folder') throw usage(`explain --tree takes a file, and '${word}' is a folder`);
  if (kind === 'link' || isBehindLink(disk, root, path)) throw usage(`'${word}' is a symbolic link, and a rule never judges one, so it has no tree`);
  if (kind === 'other') throw usage(`'${word}' is no regular file, and a rule never judges one, so it has no tree`);
}

export async function treeAnswer({ cwd, tools }: CommandContext, word: string): Promise<TreeOfFile> {
  const root = openRoot(tools, cwd);
  // For the memory the settings give a run. The tree of a file is printed under settings that do not parse too, and then the default holds.
  configErrors(tools, root);
  const { listed, files, read } = workFiles(tools, root);
  const path = namedPath({ tools, root, cwd, listed, word });
  requirePlainFile(tools.disk, root, path, word);
  const bytes = bytesOf(read, path);
  if (isBinary(bytes)) throw usage(`'${word}' is binary, and a rule never judges a binary file, so it has no tree`);
  const text = decode(bytes);
  return { path, text, ...(await treeOfFile(tools.readers, { root, files, read }, { path, text })) };
}
