import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../harness/sets.ts';
import { cardHead } from '../../site/theme/card.mjs';

export const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

export const pages = new Set((JSON.parse(read('docs/topics.json')) as Array<{ id: string }>).map((topic) => topic.id));

export type Copy = { [key: string]: string | Copy };

export function entries(copy: Copy, path = ''): Array<{ key: string; value: string }> {
  return Object.entries(copy).flatMap(([key, value]) => (typeof value === 'string' ? [{ key: `${path}${key}`, value }] : entries(value, `${path}${key}.`)));
}

export const png = (width: number, height: number, bytes = 1000): Buffer => {
  const file = Buffer.alloc(bytes);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(file);
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return file;
};

export const cardTags = (): string => cardHead().map(([, attributes]) => `<meta ${Object.entries(attributes as Record<string, string>).map(([key, value]) => `${key}="${value.replace(/"/g, '&quot;')}"`).join(' ')}>`).join('');

export const card = (page: string): string => `<a id="tutorial-${page}" class="chapter" href="https://docs.lawcheck.dev/${page}.html"><img alt="" loading="lazy" src="/film/${page}.jpg" width="1920" height="1080"><span>Title</span><small>Chapter 1</small></a>`;
