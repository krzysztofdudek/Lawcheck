import { EXTENSION_TO_LANGUAGE } from '@chrisdudek/runes/grammars';
import { LANGUAGES, READ_ENDINGS } from '../../dist/core/law/languages.js';

export async function extensionsRead(): Promise<{ listed: string[]; read: string[] }> {
  const read = Object.entries(EXTENSION_TO_LANGUAGE as Record<string, string>).filter(([, language]) => LANGUAGES.includes(language)).map(([ending]) => ending);
  return { listed: [...READ_ENDINGS].sort(), read: [...read, '.vue', '.svelte'].sort() };
}
