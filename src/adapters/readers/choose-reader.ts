import { extname, posix } from 'node:path';
import { getLanguageForExtension, relationLanguageForPath } from '@chrisdudek/runes/grammars';
import { sfcScriptView } from '@chrisdudek/runes/relations';
import { USES_FILE_BYTES } from '../../core/report/limits.js';
import { RUNES } from './runes.js';
import type { Runes } from './runes.js';

export interface ScriptView {
  language: string;
  parsePath: string;
  content: string;
}

export type Reader = { reader: false } | { reader: true; view: ScriptView | null };

export type Siblings = (path: string) => string[];

const SFC = new Set(['.vue', '.svelte']);

// The languages whose files use each other by declared names, so a use is resolved only once every file of the group is read.
const GROUPS: Record<string, string> = { java: 'jvm', kotlin: 'jvm', csharp: 'csharp', ruby: 'ruby', rust: 'rust' };

export function groupOf(language: string): string | undefined {
  return GROUPS[language];
}

export function siblingsOf(files: string[]): Siblings {
  const byDir = new Map<string, string[]>();
  for (const file of files) {
    const dir = posix.dirname(file);
    let names = byDir.get(dir);
    if (names === undefined) byDir.set(dir, (names = []));
    names.push(posix.basename(file));
  }
  return (path) => byDir.get(posix.dirname(path)) ?? [];
}

export function isComponent(path: string): boolean {
  return SFC.has(extname(path).toLowerCase());
}

export function languageOfPath(path: string, siblings: Siblings): string | null {
  return relationLanguageForPath(path, () => siblings(path));
}

export function readerOf(path: string, text: string, siblings: Siblings, runes: Runes = RUNES): Reader {
  if (isComponent(path)) {
    const view = sfcScriptView(path, text);
    return { reader: true, view: view === null ? null : { language: view.language, parsePath: view.parsePath, content: view.content } };
  }
  const language = languageOfPath(path, siblings);
  if (language === null || runes.extractorForLanguage(language) === undefined) return { reader: false };
  return { reader: true, view: { language, parsePath: path, content: text } };
}

export function isTooLarge(view: ScriptView): boolean {
  return Buffer.byteLength(view.content, 'utf8') > USES_FILE_BYTES;
}

// Runes picks the grammar by the ending of the path, and the header of a C++ file ends as one of C does.
export function languageBesideEnding({ parsePath, language }: ScriptView): string | undefined {
  return getLanguageForExtension(extname(parsePath)) === language ? undefined : language;
}
