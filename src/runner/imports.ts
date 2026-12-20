import { registerHooks } from 'node:module';
import type { MissingImport } from '../protocol/runner-messages.js';
import { reach, tagged, untagged } from './trace.js';

// Node's error for a module it cannot find names the file it looked for, not the import that led there, so the runner keeps the import and the module that wrote it.
const missing = new WeakMap<object, { specifier: string; parent: string | null }>();

function keepMissing(error: unknown, specifier: string, parent: string | undefined): void {
  if (typeof error !== 'object' || error === null || missing.has(error)) return;
  if ((error as { code?: unknown }).code === 'ERR_MODULE_NOT_FOUND') missing.set(error, { specifier, parent: untagged(parent ?? null) });
}

export function hookImports(): void {
  registerHooks({
    resolve(specifier, context, next) {
      try {
        const found = next(specifier, context);
        if (found.url.startsWith('node:')) reach(found.url);
        const url = tagged(found.url, context.parentURL);
        return url === found.url ? found : { ...found, url };
      } catch (error) {
        keepMissing(error, specifier, context.parentURL);
        throw error;
      }
    },
  });
}

export function missingOf(error: unknown): MissingImport | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const kept = missing.get(error);
  if (kept === undefined) return undefined;
  const url = (error as { url?: unknown }).url;
  return { ...kept, url: typeof url === 'string' ? untagged(url) : null };
}
