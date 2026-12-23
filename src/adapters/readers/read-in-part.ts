import { posix } from 'node:path';
import type { FileView } from '@chrisdudek/runes/relations';
import type { UnreadableConfig } from '../../core/doors/readers.js';

const MANIFEST = 'Package.swift';

// Whether no Package.swift that can be read says which module holds a Swift file. Runes tells of a project of Xcode, XcodeGen or Tuist and of a target it cannot place. It tells nothing of a folder that Bazel builds, or whose project git ignores, so there the missing Package.swift says it.
export function hasNoModule(path: string, files: FileView, unreadable: readonly UnreadableConfig[]): boolean {
  const isUnplaced = (folder: string) => unreadable.some(({ what, file }) => {
    return posix.dirname(file) === folder && (what === 'modules' || posix.basename(file) === MANIFEST);
  });
  for (let folder = posix.dirname(path); !isUnplaced(folder); folder = posix.dirname(folder)) {
    if (files.exists(posix.join(folder, MANIFEST))) return false;
    if (folder === '.') return true;
  }
  return true;
}

// An import or a url() of a file. An address with a scheme, or one that starts with //, leads out of the repository.
const NAMES_FILE = /(?:(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["']|\burl\(\s*["']?)(?![a-z][\w+.-]*:|\/\/)[\w./@#~]/i;

// Whether a script or a style written inside a page names a file. One pass over the tags, so a page of thousands of open ones takes no longer than its length.
export function pageCodeNamesFiles(page: string): boolean {
  let open: { name: string; from: number } | null = null;
  for (const { 0: tag, 1: name = '', index } of page.matchAll(/<\/?(script|style)\b/gi)) {
    const isEnd = tag.startsWith('</');
    if (open === null) {
      if (!isEnd) open = { name: name.toLowerCase(), from: index };
    } else if (isEnd && name.toLowerCase() === open.name) {
      if (NAMES_FILE.test(page.slice(open.from, index))) return true;
      open = null;
    }
  }
  return open !== null && NAMES_FILE.test(page.slice(open.from));
}
