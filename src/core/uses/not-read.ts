import type { TypeDef } from '../law/law.js';
import { plural } from '../text/numbers.js';

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : 'no extension';
}

// Documents and data. A may_use list restricts what code uses, so such a file is not named as one whose uses nobody read. An ending that is not here keeps the warning, so a language no reader takes is never passed over in silence; .css, .html, .mdx and .proto are left out because such files name other files.
const DATA = new Set(
  '.json .json5 .jsonc .jsonl .ndjson .yaml .yml .toml .ini .cfg .conf .properties .csv .tsv .xml .plist .svg .md .markdown .txt .rst .adoc .sql .graphql .gql .lock .snap .map .po'.split(' '),
);

export function isData(path: string): boolean {
  return DATA.has(extensionOf(path).toLowerCase());
}

export function notReadMessage(type: string, paths: string[]): string {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const extension = extensionOf(path);
    counts.set(extension, (counts.get(extension) ?? 0) + 1);
  }
  const parts = [...counts.keys()].sort().map((extension) => `${counts.get(extension)} ${extension}`);
  const files = plural(paths.length, 'file');
  return `${files} of type ${type} ${paths.length === 1 ? 'is' : 'are'} not read for uses: ${parts.join(', ')}`;
}

export interface NotRead {
  type: TypeDef;
  debt: boolean;
  files: number;
  message: string;
}

export function notRead(unread: { path: string; type: TypeDef; debt: boolean }[]): NotRead[] {
  const groups = new Map<string, { type: TypeDef; debt: boolean; paths: string[] }>();
  for (const { path, type, debt } of unread) {
    const key = `${debt}\0${type.id}`;
    let group = groups.get(key);
    if (group === undefined) groups.set(key, (group = { type, debt, paths: [] }));
    group.paths.push(path);
  }
  return [...groups.values()].map(({ type, debt, paths }) => {
    return { type, debt, files: paths.length, message: notReadMessage(type.id, paths) };
  });
}
