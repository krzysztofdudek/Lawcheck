import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MANIFEST = fileURLToPath(new URL('../../../package.json', import.meta.url));

export const RUNNER = fileURLToPath(new URL('../../runner/runner.js', import.meta.url));
export const GUARD = fileURLToPath(new URL('../../guard/guard.js', import.meta.url));
export const PARSE_THREAD = new URL('../../parser/parse-thread.js', import.meta.url);

// The folder as Node loaded it, which under Yarn's Plug'n'Play lies inside a zip archive, where the disk has no such folder.
export const LOADED_FROM = join(dirname(MANIFEST), sep);
export const GRAMMARS = join(LOADED_FROM, 'dist', 'grammars');
export const DOCS_DIR = join(LOADED_FROM, 'docs', sep);

export function packageDir(): string {
  return realpathSync(LOADED_FROM);
}

// The text of a file of docs/, or null when this installation lacks it.
export function docText(file: string): string | null {
  try {
    return readFileSync(`${DOCS_DIR}${file}`, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return null;
  }
}

export function version(): string {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { version: string };
  return manifest.version;
}

export function treeSitterWasm(): string {
  return fileURLToPath(import.meta.resolve('web-tree-sitter/web-tree-sitter.wasm'));
}
