import { parse } from 'yaml';
import { compileList, patternProblem } from '../law/glob.js';

function workspaceValue(text: string): object {
  try {
    const value: unknown = parse(text);
    return typeof value === 'object' && value !== null ? value : {};
  } catch {
    // pnpm refuses a file that does not parse, so it names no member and no catalog.
    return {};
  }
}

const keyed = (value: unknown, key: string): unknown => {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
};

function globsOf(text: string): string[] {
  const listed = keyed(workspaceValue(text), 'packages');
  if (!Array.isArray(listed)) return [];
  const written = listed.filter((glob): glob is string => typeof glob === 'string');
  return written.map((glob) => `${glob.replace(/^(!?)\.\//, '$1').replace(/\/$/, '')}/package.json`);
}

// Whether a folder, written from the folder of the pnpm-workspace.yaml, holds a member of its workspace. pnpm matches each glob against the package.json of a folder. The root is always one, and with no packages listed it is the only one.
export function pnpmMembers(text: string): (folder: string) => boolean {
  const listed = compileList(globsOf(text).filter((glob) => patternProblem(glob) === null));
  return (folder) => folder === '' || listed(`${folder}/package.json`);
}

// The version a dependency written as catalog: or catalog:<name> stands for, or the spec as written when it names no catalog entry.
export function catalogSpec(text: string, spec: string, dependency: string): string {
  if (!spec.startsWith('catalog:')) return spec;
  const named = spec.slice('catalog:'.length);
  const value = workspaceValue(text);
  const listed = keyed(keyed(value, 'catalogs'), named === '' ? 'default' : named);
  const catalog = named === '' || named === 'default' ? (keyed(value, 'catalog') ?? listed) : listed;
  const written = keyed(catalog, dependency);
  return typeof written === 'string' ? written : spec;
}
