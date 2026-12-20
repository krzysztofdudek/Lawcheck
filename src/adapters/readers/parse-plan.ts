import { decode, isBinary } from '../../core/text/lines.js';
import { groupOf, isComponent, languageOfPath, siblingsOf } from './choose-reader.js';
import type { ScriptView } from '../../core/doors/readers.js';

export interface Parse {
  path: string;
  view: ScriptView;
  declarations: boolean;
  uses: boolean;
}

interface ToRead {
  files: string[];
  bytes: (path: string) => Uint8Array;
  read: { path: string; view: ScriptView | null }[];
}

// A language of a name-binding group names no file in its imports, so a use is found only once every file of the group has said what it declares.
export function parsesOf({ files, bytes, read }: ToRead): Map<string, Parse> {
  const parses = new Map<string, Parse>();
  for (const { path, view } of read) {
    if (view !== null) parses.set(path, { path, view, declarations: false, uses: true });
  }
  const groups = new Set([...parses.values()].map(({ view }) => groupOf(view.language)).filter((group) => group !== undefined));
  if (groups.size === 0) return parses;
  const siblings = siblingsOf(files);
  for (const path of files) {
    if (isComponent(path)) continue;
    const language = languageOfPath(path, siblings);
    if (language === null || !groups.has(groupOf(language) ?? '')) continue;
    const known = parses.get(path);
    if (known !== undefined) {
      known.declarations = true;
      continue;
    }
    const read = bytes(path);
    if (isBinary(read)) continue;
    parses.set(path, { path, view: { language, parsePath: path, content: decode(read) }, declarations: true, uses: false });
  }
  return parses;
}
