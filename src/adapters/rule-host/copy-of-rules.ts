import { realpathSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';

// Node names a module by its real path, which differs from the copy's path when the root lies below a link, as the temporary folders of macOS do.
function copyTops(folder: string): string[] {
  try {
    const real = realpathSync(folder);
    return real === folder ? [folder] : [folder, real];
  } catch {
    return [folder];
  }
}

function inCopy(tops: string[], url: string): string | null {
  let path: string;
  try {
    path = fileURLToPath(url);
  } catch {
    return null;
  }
  for (const top of tops) {
    const inside = relative(top, path);
    if (inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)) return inside.split(sep).join('/');
  }
  return null;
}

function decoded(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

function outsideCopy(text: string, tops: string[]): string {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let out = text;
  for (const top of tops) {
    out = out.replace(new RegExp(`${escape(top + sep)}([^'"\\s]*)`, 'g'), (_, rest: string) => rest.split(sep).join('/'));
    out = out.replace(new RegExp(`${escape(`${pathToFileURL(top).href}/`)}([^'"\\s]*)`, 'g'), (_, rest: string) => decoded(rest));
  }
  return out;
}

export function copyOfRules(folder: string, ref: string, again: string): CopyOfRules {
  return {
    ref,
    again,
    fileAt: (url) => inCopy(copyTops(folder), url),
    asInCommit: (text) => outsideCopy(text, copyTops(folder)),
  };
}
