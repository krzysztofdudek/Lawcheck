import { createRequire } from 'node:module';
import { readWith } from './yaml-read.js';
import type { Yaml, YamlRead } from './yaml-read.js';

let library: Yaml | null = null;

function isYaml(loaded: unknown): loaded is Yaml {
  if (typeof loaded !== 'object' || loaded === null) return false;
  return ['LineCounter', 'parseDocument', 'visit', 'isScalar'].every((name) => name in loaded);
}

// Loaded before any rule, though most rules read none, and taken out of Node's cache, so no rule meets it: a rule can change that cache, its prototype and how Node loads a module. The tool names the file, because under the permission model a runner cannot look for a package.
export function loadYaml(file: string): void {
  const load = createRequire(file);
  const loaded: unknown = load(file);
  if (!isYaml(loaded)) throw new Error('the YAML library of Lawcheck does not load');
  const folder = file.slice(0, Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);
  for (const path of Object.keys(load.cache)) if (path.startsWith(folder)) delete load.cache[path];
  library = loaded;
}

export function readYaml(text: unknown): YamlRead {
  if (typeof text !== 'string') throw new TypeError('readYaml takes a text');
  if (library === null) throw new Error('the runner was started without the YAML library of Lawcheck');
  return readWith(library, text);
}
