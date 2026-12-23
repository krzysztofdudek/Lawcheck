import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { lawcheck, NO_CONSOLE, write } from './helpers.ts';

// Every file and folder of .lawcheck/ with its bytes, the reader cache included.
export function held(s: string): Record<string, string> {
  const top = join(s, '.lawcheck');
  if (!existsSync(top)) return {};
  const out: Record<string, string> = {};
  for (const entry of readdirSync(top, { recursive: true, withFileTypes: true })) {
    const full = join(entry.parentPath, entry.name);
    out[relative(top, full).split(sep).join('/')] = entry.isFile() ? readFileSync(full, 'base64') : lstatSync(full).isSymbolicLink() ? 'link' : 'folder';
  }
  return out;
}

export function lawText({ rules = '  no-console:\n    why: Only the command layer writes to the terminal.\n', mayUse = '' } = {}): string {
  return `lawcheck: 0.1.0\n${rules === '' ? '' : `rules:\n${rules}`}types:\n  library:\n    about: Code the commands call.\n    paths: ["src/core/**"]\n${rules === '' ? '' : '    rules: [no-console]\n'}${mayUse}  command:\n    about: The command layer.\n    paths: ["src/cli/**"]\n`;
}

export function draft(s: string, folder: string, law = lawText(), rule: string | null = NO_CONSOLE): void {
  write(s, `${folder}/law.yaml`, law);
  if (rule !== null) write(s, `${folder}/rules/no-console.mjs`, rule);
}

export const BREAK = 'export const total = 1;\nconsole.log(total);\n';
