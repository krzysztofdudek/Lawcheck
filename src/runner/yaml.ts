import { createRequire } from 'node:module';
import { readWith } from './yaml-read.js';
import type { Yaml, YamlRead } from './yaml-read.js';

// Taken before any rule runs, since a rule can write to process.argv. The tool names the file, because under the permission model a runner cannot look for a package.
const FILE = process.argv[2] ?? '/';
const load = createRequire(FILE);
const CACHE = load.cache;
const FOLDER = FILE.slice(0, Math.max(FILE.lastIndexOf('/'), FILE.lastIndexOf('\\')) + 1);

let library: Yaml | null = null;

function isYaml(loaded: unknown): loaded is Yaml {
  if (typeof loaded !== 'object' || loaded === null) return false;
  return ['LineCounter', 'parseDocument', 'visit', 'isScalar'].every((name) => name in loaded);
}

// The modules of the library that the cache of Node holds, taken out of it.
function takeOut(): [string, (typeof CACHE)[string]][] {
  const own = Object.keys(CACHE).filter((path) => path.startsWith(FOLDER));
  const taken = own.map((path): [string, (typeof CACHE)[string]] => [path, CACHE[path]]);
  for (const [path] of taken) delete CACHE[path];
  return taken;
}

// A copy that no rule can reach: the cache holds it neither before the load, where a rule may have put one, nor after, and what a rule loaded stays as it was.
function loadApart(): Yaml {
  const theirs = takeOut();
  try {
    const loaded: unknown = load(FILE);
    if (!isYaml(loaded)) throw new Error('the YAML library of Lawcheck does not load');
    return loaded;
  } finally {
    takeOut();
    for (const [path, module] of theirs) CACHE[path] = module;
  }
}

// Each rule reads with a copy of its own, as it has its own copies of its modules: one that changed how Node loads a module changed only its own.
export function forgetYaml(): void {
  library = null;
}

// Loaded at the first read, because most rules read none.
export function readYaml(text: unknown): YamlRead {
  if (typeof text !== 'string') throw new TypeError('readYaml takes a text');
  library ??= loadApart();
  return readWith(library, text);
}
