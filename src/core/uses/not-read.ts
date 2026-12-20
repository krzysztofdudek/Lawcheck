import type { TypeDef } from '../law/law.js';
import { plural } from '../text/numbers.js';

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : 'no extension';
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
  return [...groups.values()].map(({ type, debt, paths }) => ({ type, debt, message: notReadMessage(type.id, paths) }));
}
