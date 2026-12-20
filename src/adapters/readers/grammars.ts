import { primaryExtensionForLanguage } from '@chrisdudek/runes/grammars';
import type { ErrorItem } from '../../core/report/shapes.js';
import { firstLine } from '../../core/text/lines.js';
import { GRAMMARS } from '../own-files/package.js';
import { RUNES } from './runes.js';
import type { Host, Runes } from './runes.js';

export const LANGUAGES = ['typescript', 'tsx', 'javascript', 'python', 'go', 'rust', 'java', 'kotlin', 'csharp', 'c', 'cpp', 'php', 'ruby'];

// Runes tells the developer of Lawcheck to run its build, which no user of an installed Lawcheck can do.
function grammarProblem(language: string, error: unknown): string {
  return `the grammar of ${language} cannot be loaded: ${firstLine(error).replace(/[;,.]?\s*build it with buildGrammars[^]*$/, '')}`;
}

export async function loadGrammar(host: Host, language: string): Promise<ErrorItem | null> {
  try {
    await host.getParser(primaryExtensionForLanguage(language) ?? '');
    return null;
  } catch (error) {
    return {
      code: 'parser-failed',
      file: null,
      line: null,
      message: grammarProblem(language, error),
      next: 'reinstall Lawcheck; a grammar it ships cannot be loaded',
    };
  }
}

export async function loadGrammars(grammarDir: string = GRAMMARS, runes: Runes = RUNES): Promise<ErrorItem | null> {
  const host = runes.createHost(grammarDir);
  for (const language of LANGUAGES) {
    const failed = await loadGrammar(host, language);
    if (failed !== null) return failed;
  }
  return null;
}
