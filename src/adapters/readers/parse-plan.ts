import type { Read } from '../../core/law/typing.js';
import { decode } from '../../core/text/lines.js';
import { groupOf, isComponent, languageOfPath } from './choose-reader.js';
import type { ScriptView, Siblings } from '../../core/doors/readers.js';

export interface Parse {
  path: string;
  // Of a file read only for what it declares, the disk is read anew at each look at the view, so the plan holds no text of a whole language.
  readonly view: ScriptView;
  declarations: boolean;
  uses: boolean;
}

export interface Plan {
  parses: Map<string, Parse>;
  // The name-binding groups of the files whose uses are read, and those of them whose names are not known yet.
  groups: Set<string>;
  toLearn: Set<string>;
}

interface ToRead {
  files: string[];
  bytes: Read;
  read: { path: string; view: ScriptView | null }[];
  siblings: Siblings;
  languageOf?: ((path: string) => string | null) | undefined;
  isKnown: (group: string) => boolean;
}

// A language of a name-binding group names no file in its imports, so a use is found only once every file of the group has said what it declares.
export function planOf({ files, bytes, read, siblings, languageOf, isKnown }: ToRead): Plan {
  const parses = new Map<string, Parse>();
  for (const { path, view } of read) {
    if (view !== null) parses.set(path, { path, view, declarations: false, uses: true });
  }
  const groups = new Set([...parses.values()].map(({ view }) => groupOf(view.language)).filter((group) => group !== undefined));
  const toLearn = new Set([...groups].filter((group) => !isKnown(group)));
  if (toLearn.size === 0) return { parses, groups, toLearn };
  for (const path of files) {
    if (isComponent(path)) continue;
    const language = languageOfPath(path, siblings, languageOf?.(path));
    if (language === null || !toLearn.has(groupOf(language) ?? '')) continue;
    const known = parses.get(path);
    if (known !== undefined) {
      known.declarations = true;
      continue;
    }
    if (bytes.startsBinary(path)) continue;
    parses.set(path, {
      path,
      get view() {
        return { language, parsePath: path, content: decode(bytes(path)) };
      },
      declarations: true,
      uses: false,
    });
  }
  return { parses, groups, toLearn };
}
