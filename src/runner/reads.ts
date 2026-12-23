// The record of which rules can read the work tree. A text of the base is judged with the files of today on disk, so what a rule reads there says nothing of the base, and the tool compares no finding of such a rule. The runner imports nothing of Lawcheck beyond src/runner/ and src/protocol/.

import { syncBuiltinESMExports } from 'node:module';
import type { Reads } from '../protocol/runner-messages.js';

// The built-in modules that give no way to a file. Any other one counts as a read, so a module that a later Node brings is on the strict side until it stands here.
const NO_FILES = new Set([
  'assert', 'assert/strict', 'async_hooks', 'buffer', 'console', 'constants', 'crypto', 'diagnostics_channel', 'events', 'os', 'path',
  'path/posix', 'path/win32', 'perf_hooks', 'process', 'punycode', 'querystring', 'stream', 'stream/consumers', 'stream/promises',
  'stream/web', 'string_decoder', 'timers', 'timers/promises', 'tty', 'url', 'util', 'util/types', 'zlib',
]);

// Kept for the life of the runner: a module that is loaded once does not pass the hook a second time.
const known = new Map<string, Reads>();
let rule = '';
let isLoading = false;
let rulesFolder: string | null = null;

export function readsOf(): Reads {
  return known.get(rule) ?? 'none';
}

export function sawRead(): void {
  if (rule !== '' && !known.has(rule)) known.set(rule, isLoading ? 'load' : 'call');
}

export function startLoad(id: string): void {
  rule = id;
  isLoading = true;
  rulesFolder = null;
}

export function endLoad(): void {
  isLoading = false;
}

export function sawBuiltin(id: string): void {
  if (!NO_FILES.has(id.replace(/^node:/, ''))) sawRead();
}

// A file of the rules or of a package is code of the rule. Any other module, such as a list of names under src/, belongs to the code that is judged.
function isOfRules(url: string): boolean {
  return !url.startsWith('file:') || url.includes('/node_modules/') || (rulesFolder !== null && url.startsWith(rulesFolder));
}

// The first module of a load is the rule itself, by the real path that Node gives it.
export function sawModule(url: string): void {
  if (isLoading && rulesFolder === null) rulesFolder = url.slice(0, url.lastIndexOf('/') + 1);
  if (!isOfRules(url)) sawRead();
}

// An import that finds nothing tells the rule that a file is not there.
export function sawMissing(specifier: string, parent: string | undefined): void {
  if (!/^(?:[./#]|file:)/.test(specifier)) return;
  if (specifier.startsWith('#') || !URL.canParse(specifier, parent) || !isOfRules(new URL(specifier, parent).href)) sawRead();
}

function counted(owner: object, name: string): void {
  const original: unknown = Reflect.get(owner, name);
  if (typeof original !== 'function') return;
  const value = function (this: unknown, ...args: unknown[]) {
    sawRead();
    return Reflect.apply(original, this, args);
  };
  Object.defineProperty(owner, name, { value, writable: true, configurable: true, enumerable: true });
}

// What the global process offers of the disk beside its modules. Standard input is a stream of node:fs here, whose class opens any file.
export function countReadsOfProcess(): void {
  for (const name of ['loadEnvFile', 'chdir']) counted(process, name);
  const stdin = Reflect.getOwnPropertyDescriptor(process, 'stdin');
  const get = stdin?.get;
  if (get !== undefined) {
    const read = () => {
      sawRead();
      return Reflect.apply(get, process, []);
    };
    Object.defineProperty(process, 'stdin', { get: read, configurable: true, enumerable: true });
  }
  // The named imports of node:process are copies, which would still lead to the functions as they were.
  syncBuiltinESMExports();
}
