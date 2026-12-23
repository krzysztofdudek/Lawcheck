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
const ROOT = `${pathToFileURL(process.cwd()).href}/`;
const PACKAGES = '/node_modules/';
const RULES = '.lawcheck/rules/';
let rule = '';
let isLoading = false;
let isImporting = false;
let rulesFolder: string | null = null;

export function readsOf(): Reads | null {
  return known.get(rule) ?? null;
}

function plainPath(address: string): string {
  try {
    return decodeURI(address);
  } catch {
    // An address that is no valid encoding is shown as it stands.
    return address;
  }
}

// A module as its author knows it: a file of the rules or of the repository by its path, and a file of a package by the name of the package.
function shownModule(url: string): string {
  const address = url.replace(/[?#].*$/, '');
  const at = address.lastIndexOf(PACKAGES);
  if (at >= 0) {
    const [first = '', second = ''] = address.slice(at + PACKAGES.length).split('/');
    return `the package ${plainPath(first.startsWith('@') ? `${first}/${second}` : first)}`;
  }
  if (rulesFolder !== null && address.startsWith(rulesFolder)) return `${RULES}${plainPath(address.slice(rulesFolder.length))}`;
  return plainPath(address.startsWith(ROOT) ? address.slice(ROOT.length) : address);
}

const PLACE = /^(file:\/\/.+?|\/.+?|[A-Za-z]:\\.+?):\d+:\d+\)?$/;
const FRAMES = 100;

// The stack as Node writes it, whatever a rule set for its own errors.
function stackNow(): string {
  const { stackTraceLimit, prepareStackTrace } = Error;
  Error.stackTraceLimit = FRAMES;
  Reflect.set(Error, 'prepareStackTrace', undefined);
  const stack = String(new Error('where').stack);
  Error.stackTraceLimit = stackTraceLimit;
  if (prepareStackTrace === undefined) Reflect.deleteProperty(Error, 'prepareStackTrace');
  else Error.prepareStackTrace = prepareStackTrace;
  return stack;
}

// The files whose code runs, the innermost first, without those of Node.
function filesRunning(): string[] {
  return stackNow().split('\n').slice(1).flatMap((line) => {
    const place = PLACE.exec(line.replace(/^\s*at (?:.*\()?/, ''))?.[1];
    if (place === undefined) return [];
    return [place.startsWith('file:') ? place : pathToFileURL(place).href];
  });
}

const folderOf = (url: string): string => url.slice(0, url.lastIndexOf('/') + 1);
// As the runner starts, only its own code runs.
const OWN = folderOf(filesRunning()[0] ?? '');

// The module that reads, for a read that passes no import. Undefined while only Node's own code runs.
function readingModule(): string | undefined {
  return filesRunning().find((url) => folderOf(url) !== OWN);
}

// what is the file, the module or the function that the rule reached, and by the module that reached it.
export function sawRead(what: string, by: string | undefined = readingModule()): void {
  if (rule === '' || known.has(rule)) return;
  known.set(rule, { when: isLoading ? 'load' : 'call', what, by: by === undefined ? null : shownModule(by) });
}

export function startLoad(id: string): void {
  rule = id;
  isLoading = true;
  rulesFolder = null;
}

// Node's own search for the module of an import, which the hook tells of once it ends.
export function whileImporting<T>(search: () => T): T {
  isImporting = true;
  try {
    return search();
  } finally {
    isImporting = false;
  }
}

export function endLoad(): void {
  isLoading = false;
}

export function sawBuiltin(id: string, by?: string): void {
  const name = id.replace(/^node:/, '');
  if (!NO_FILES.has(name)) sawRead(`node:${name}`, by);
}

// A file of the rules or of a package is code of the rule. Any other module, such as a list of names under src/, belongs to the code that is judged.
function isOfRules(url: string): boolean {
  return !url.startsWith('file:') || url.includes(PACKAGES) || (rulesFolder !== null && url.startsWith(rulesFolder));
}

function seesUrl(url: string, by?: string): void {
  if (!isOfRules(url)) sawRead(shownModule(url), by);
}

function seesPath(path: unknown, by?: string): void {
  if (typeof path === 'string') seesUrl(pathToFileURL(path).href, by);
  else sawRead('a file', by);
}

// The first module of a load is the rule itself, by the real path that Node gives it.
export function sawModule(url: string, by?: string): void {
  if (isLoading && rulesFolder === null) rulesFolder = folderOf(url);
  seesUrl(url, by);
}

// A package that names itself reaches the files of the work tree by a bare name. Node's error then holds the file it looked for, the folder of that package, or the package.json that does not offer the name.
function seesSought(error: unknown, by?: string): void {
  if (typeof error !== 'object' || error === null) return;
  const read = (name: string): unknown => Reflect.get(error, name);
  const [url, path, code, message] = [read('url'), read('path'), read('code'), read('message')];
  if (typeof url === 'string') seesUrl(url, by);
  if (typeof path === 'string') seesPath(path, by);
  if (code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' && !/[\\/]node_modules[\\/]/.test(String(message))) sawRead('package.json', by);
}

// An import that finds nothing tells the rule that a file is not there.
export function sawMissing(specifier: string, parent: string | undefined, error: unknown): void {
  seesSought(error, parent);
  if (!/^(?:[./#]|file:)/.test(specifier)) return;
  if (specifier.startsWith('#') || !URL.canParse(specifier, parent)) sawRead(specifier, parent);
  else seesUrl(new URL(specifier, parent).href, parent);
}

function counted(owner: object, name: string): void {
  const original: unknown = Reflect.get(owner, name);
  if (typeof original !== 'function') return;
  const value = function (this: unknown, ...args: unknown[]) {
    sawRead(`process.${name}`);
    return Reflect.apply(original, this, args);
  };
  Object.defineProperty(owner, name, { value, writable: true, configurable: true, enumerable: true });
}

// Node's own loader calls these two by another name, so only a module that asks for one passes the getter.
function countGetter(owner: object, name: string): void {
  const found = Reflect.getOwnPropertyDescriptor(owner, name);
  const get = found?.get;
  if (get === undefined) return;
  const read = () => {
    sawRead("Node's loader of modules");
    return Reflect.apply(get, owner, []);
  };
  Object.defineProperty(owner, name, { ...found, get: read });
}

function countExtensions(loader: object): void {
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
}

// A search that finds nothing tells as much as one that finds a file. Node searches by itself for the error of an import, and the hook tells of that import. Node looks for a package in its own global folders too, which are no part of the work tree.
function countFindPath(loader: object): void {
  const find: unknown = Reflect.get(loader, '_findPath');
  if (typeof find !== 'function') return;
  Reflect.set(loader, '_findPath', function (this: unknown, ...args: unknown[]) {
    const found: unknown = Reflect.apply(find, this, args);
    if (typeof found === 'string') seesPath(found);
    else if (!isImporting) {
      const [request, folders] = args;
      const global: unknown = Reflect.get(loader, 'globalPaths');
      for (const folder of Array.isArray(folders) ? folders : ['']) {
        if (Array.isArray(global) && global.includes(folder)) continue;
        seesPath(folder === '' ? request : `${String(folder)}/${String(request)}`);
      }
    }
    return found;
  });
}

// require.resolve passes no hook. A name of a built-in module is no path.
function countResolve(loader: object): void {
  const resolve: unknown = Reflect.get(loader, '_resolveFilename');
  if (typeof resolve !== 'function') return;
  Reflect.set(loader, '_resolveFilename', function (this: unknown, ...args: unknown[]) {
    try {
      const found: unknown = Reflect.apply(resolve, this, args);
      if (typeof found === 'string' && /[\\/]/.test(found) && !found.startsWith('node:') && !NO_FILES.has(found)) seesPath(found);
      return found;
    } catch (error) {
      if (!isImporting) seesSought(error);
      throw error;
    }
  });
}

// A CommonJS module holds the loaders of Node in module.constructor and in require.extensions, and a loader it calls itself reads a file that passes no hook. Node calls them too, with the files of the rule and its packages.
export function countReadsOfLoaders(): void {
  const loader = process.getBuiltinModule('node:module');
  for (const name of ['_stat', '_readPackage']) countGetter(loader, name);
  countExtensions(loader);
  countFindPath(loader);
  countResolve(loader);
}

// What the global process offers of the disk beside its modules. Standard input is empty here, and Node makes a stream of node:fs of it, whose class opens any file. An empty stream of its own takes that place, since an import of node:process looks at each of its values.
export function countReadsOfProcess(): void {
  for (const name of ['loadEnvFile', 'chdir']) counted(process, name);
  const { Readable } = process.getBuiltinModule('node:stream');
  const value = Object.assign(Readable.from([]), { fd: 0 });
  Object.defineProperty(process, 'stdin', { value, writable: false, configurable: true, enumerable: true });
  // The named imports of node:process are copies, which would still lead to the functions as they were.
  syncBuiltinESMExports();
}
