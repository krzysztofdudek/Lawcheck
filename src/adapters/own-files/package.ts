import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MANIFEST = fileURLToPath(new URL('../../../package.json', import.meta.url));

// Takes the source of a program, because a use through new URL is judged only when it names a file of the repository. The build leaves the program at the same place under the ending .js.
export function builtFrom(source: URL): URL {
  return new URL(source.href.replace(/\.ts$/, '.js'));
}

export const RUNNER = fileURLToPath(builtFrom(new URL('../../runner/runner.ts', import.meta.url)));
export const GUARD = fileURLToPath(builtFrom(new URL('../../guard/guard.ts', import.meta.url)));
export const PARSE_THREAD = builtFrom(new URL('../../parser/parse-thread.ts', import.meta.url));

// The folder as Node loaded it, which under Yarn's Plug'n'Play lies inside a zip archive, where the disk has no such folder.
export const LOADED_FROM = join(dirname(MANIFEST), sep);
export const GRAMMARS = join(LOADED_FROM, 'dist', 'grammars');
export const DOCS_DIR = join(LOADED_FROM, 'docs', sep);

// The YAML library a rule reads with, as the real files a runner may load: a package manager may link it, and hoist it out of Lawcheck's folder.
export function yamlLibrary(): { entry: string; folder: string } {
  const at = (name: string) => fileURLToPath(import.meta.resolve(name));
  return { entry: at('yaml'), folder: dirname(at('yaml/package.json')) };
}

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
