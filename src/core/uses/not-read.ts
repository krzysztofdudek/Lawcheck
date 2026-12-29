import type { TypeDef } from '../law/law.js';
import { plural } from '../text/numbers.js';

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : 'no extension';
}

// Documents and data. A may_use list restricts what code uses, so such a file is not named as one whose uses nobody read. An ending that is not here keeps the warning, so a language no reader takes is never passed over in silence; .mdx and .proto are left out because such files name other files.
const DATA = new Set(
  '.json .json5 .jsonc .jsonl .ndjson .yaml .yml .toml .ini .cfg .conf .properties .csv .tsv .xml .plist .svg .md .markdown .txt .rst .adoc .sql .graphql .gql .lock .snap .map .po .prisma'.split(' '),
);

// added holds the endings of 'data' of the law, in lower case.
export function isData(path: string, added: string[] | null = null): boolean {
  const ending = extensionOf(path).toLowerCase();
  return DATA.has(ending) || (added?.includes(ending) ?? false);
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

// Why a file whose uses are read may still use a file its may_use forbids: no Package.swift places the Swift file in a module, or the scripts and styles inside a page name other files.
export type ReadInPart = 'no-module' | 'page-code';

function inPartMessage(type: string, count: number, why: ReadInPart): string {
  const files = `${plural(count, 'file')} of type ${type}`;
  const isOne = count === 1;
  if (why === 'page-code') return `${files} ${isOne ? 'holds' : 'hold'} scripts or styles that name other files and are not read`;
  return `${files} ${isOne ? 'names' : 'name'} Swift types that are not followed, because no Package.swift says which files share a module`;
}

export interface Unread {
  path: string;
  type: TypeDef;
  debt: boolean;
  // Left out for a file no reader takes.
  why?: ReadInPart;
}

export interface NotRead {
  type: TypeDef;
  debt: boolean;
  files: number;
  message: string;
}

export function notRead(unread: Unread[]): NotRead[] {
  const groups = new Map<string, Omit<Unread, 'path'> & { paths: string[] }>();
  for (const { path, type, debt, why } of unread) {
    const key = `${debt}\0${type.id}\0${why ?? ''}`;
    let group = groups.get(key);
    if (group === undefined) groups.set(key, (group = { type, debt, ...(why === undefined ? {} : { why }), paths: [] }));
    group.paths.push(path);
  }
  return [...groups.values()].map(({ type, debt, why, paths }) => {
    const message = why === undefined ? notReadMessage(type.id, paths) : inPartMessage(type.id, paths.length, why);
    return { type, debt, files: paths.length, message };
  });
}
