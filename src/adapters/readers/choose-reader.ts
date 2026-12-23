import { extname, posix } from 'node:path';
import { getLanguageForExtension, relationLanguageForPath } from '@chrisdudek/runes/grammars';
import { sfcScriptView } from '@chrisdudek/runes/relations';
import { hasNoEnding } from '../../core/law/law.js';
import { RUNES } from './runes.js';
import type { Runes } from './runes.js';
import type { ScriptView, Reader, Siblings } from '../../core/doors/readers.js';
import type { ParseJob, Wanted } from '../../protocol/parse-thread.js';

const SFC = new Set(['.vue', '.svelte']);

// The languages whose files use each other by declared names, so a use is resolved only once every file of the group is read.
const GROUPS: Record<string, string> = { java: 'jvm', kotlin: 'jvm', csharp: 'csharp', ruby: 'ruby', rust: 'rust', swift: 'swift' };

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

// declared is the language the type of the file names, which counts only where the name shows none.
export function languageOfPath(path: string, siblings: Siblings, declared: string | null = null): string | null {
  return relationLanguageForPath(path, () => siblings(path)) ?? (hasNoEnding(path) ? declared : null);
}

interface ReadBy {
  declared?: string | null | undefined;
  runes?: Runes;
}

export function readerOf(path: string, text: string, siblings: Siblings, { declared = null, runes = RUNES }: ReadBy = {}): Reader {
  if (isComponent(path)) {
    const view = sfcScriptView(path, text);
    return { reader: true, view: view === null ? null : { language: view.language, parsePath: view.parsePath, content: view.content } };
  }
  const language = languageOfPath(path, siblings, declared);
  if (language === null || runes.extractorForLanguage(language) === undefined) return { reader: false };
  return { reader: true, view: { language, parsePath: path, content: text } };
}

type JobAsked = Pick<ParseJob, 'tree'> & { wanted?: Wanted | undefined };

export function jobOf(view: ScriptView, { tree, wanted }: JobAsked): Omit<ParseJob, 'id'> {
  const job: Omit<ParseJob, 'id'> = { path: view.parsePath, content: view.content, tree };
  const beside = languageBesideEnding(view);
  if (beside !== undefined) job.language = beside;
  if (wanted !== undefined) job.wanted = wanted;
  return job;
}

// Runes picks the grammar by the ending of the path, and the header of a C++ file ends as one of C does.
function languageBesideEnding({ parsePath, language }: ScriptView): string | undefined {
  return getLanguageForExtension(extname(parsePath)) === language ? undefined : language;
}
