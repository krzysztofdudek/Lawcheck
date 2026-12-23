import { LANGUAGES } from '../../core/law/languages.js';
import { errorItem } from '../../core/report/errors.js';
import { getGrammarForExtension, primaryExtensionForLanguage } from '@chrisdudek/runes/grammars';
import type { ErrorItem } from '../../core/report/shapes.js';
import { firstLine } from '../../core/text/lines.js';
import { GRAMMARS } from '../own-files/package.js';
import { RUNES } from './runes.js';
import type { Host, Runes } from './runes.js';

export { LANGUAGES };

function grammarFile(language: string): string | undefined {
  return getGrammarForExtension(primaryExtensionForLanguage(language) ?? '')?.wasmFile;
}

// Fewer than the languages, since zsh is read with the grammar of bash.
export const GRAMMAR_COUNT = new Set(LANGUAGES.map(grammarFile)).size;

// Runes tells the developer of Lawcheck to run its build, which no user of an installed Lawcheck can do.
function grammarProblem(language: string, error: unknown): string {
  return `the grammar of ${language} cannot be loaded: ${firstLine(error).replace(/[;,.]?\s*build it with buildGrammars[^]*$/, '')}`;
}

export async function loadGrammar(host: Host, language: string): Promise<ErrorItem | null> {
  try {
    await host.getParser(primaryExtensionForLanguage(language) ?? '');
    return null;
  } catch (error) {
    return errorItem('parser-failed', grammarProblem(language, error), { next: 'reinstall Lawcheck; a grammar it ships cannot be loaded' });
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
