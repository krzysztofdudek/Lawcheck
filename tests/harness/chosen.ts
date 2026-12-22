import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMIT_GROUPS, NIGHTLY_GROUPS, ROOT, setFiles } from './sets.ts';

export const ID = /^(tests? \d+|I-[a-z][a-z0-9]*-\d+|S\d+-\d+|U-\d+|R-\d+|T[1-8])$/;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function idPattern(id: string): string {
  const row = /^tests? (\d+)$/.exec(id);
  if (row !== null) return `/^tests? (\\d+(, | and ))*${row[1]}(?!\\d)/`;
  return `/(^|[^\\w-])${escape(id)}([^\\w-]|$)/`;
}

export function holding(files: string[], id: string): string[] {
  const needle = new RegExp(idPattern(id).slice(1, -1).replace('^', "(^|['`])"));
  return files.filter((file) => needle.test(readFileSync(join(ROOT, file), 'utf8')));
}

export function chosenTests(value: string): string[] {
  return value.split(',').map((id) => id.trim().replace(/^tests /, 'test ')).filter((id) => id !== '');
}

export function everyTestFile(): string[] {
  return (['commit', 'nightly'] as const).flatMap((speed) => setFiles(speed, [...new Set(Object.values(speed === 'nightly' ? NIGHTLY_GROUPS : COMMIT_GROUPS).flat())]));
}
