// The record of which rules can read the work tree. A text of the base is judged with the files of today on disk, so what a rule reads there says nothing of the base, and the tool compares no finding of such a rule. The runner imports nothing of Lawcheck beyond src/runner/ and src/protocol/.

import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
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

// An import that finds nothing tells the rule that a file is not there. A package that names itself reaches the files of the work tree by a bare name, and Node's error then holds the file it looked for.
export function sawMissing(specifier: string, parent: string | undefined, error: unknown): void {
  const sought: unknown = typeof error === 'object' && error !== null ? Reflect.get(error, 'url') : undefined;
  if (typeof sought === 'string' && !isOfRules(sought)) sawRead();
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

function seesPath(path: unknown): void {
  if (typeof path !== 'string' || !isOfRules(pathToFileURL(path).href)) sawRead();
}

// Node's own loader calls these two by another name, so only a module that asks for one passes the getter.
function countGetter(owner: object, name: string): void {
  const found = Reflect.getOwnPropertyDescriptor(owner, name);
  const get = found?.get;
  if (get === undefined) return;
  const read = () => {
    sawRead();
    return Reflect.apply(get, owner, []);
  };
  Object.defineProperty(owner, name, { ...found, get: read });
}

// A CommonJS module holds the loaders of Node in module.constructor and in require.extensions, and a loader it calls itself reads a file that passes no hook. Node calls them too, with the files of the rule and its packages.
export function countReadsOfLoaders(): void {
  const loader = process.getBuiltinModule('node:module');
  for (const name of ['_stat', '_readPackage']) countGetter(loader, name);
  const extensions: unknown = Reflect.get(loader, '_extensions');
  if (typeof extensions !== 'object' || extensions === null) return;
  for (const ending of Object.keys(extensions)) {
    const original: unknown = Reflect.get(extensions, ending);
    if (typeof original !== 'function') continue;
    Reflect.set(extensions, ending, function (this: unknown, ...args: unknown[]) {
      seesPath(args[1]);
      return Reflect.apply(original, this, args);
    });
  }
  const find: unknown = Reflect.get(loader, '_findPath');
  if (typeof find !== 'function') return;
  Reflect.set(loader, '_findPath', function (this: unknown, ...args: unknown[]) {
    const found: unknown = Reflect.apply(find, this, args);
    if (typeof found === 'string') seesPath(found);
    return found;
  });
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
