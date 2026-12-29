import { parse } from 'yaml';
import { compileList, patternProblem } from '../law/glob.js';

function globsOf(text: string): string[] {
  let value: unknown;
  try {
    value = parse(text);
  } catch {
    // pnpm refuses a file that does not parse, so it names no member.
    return [];
  }
  const listed: unknown = typeof value === 'object' && value !== null && 'packages' in value ? value.packages : null;
  if (!Array.isArray(listed)) return [];
  const written = listed.filter((glob): glob is string => typeof glob === 'string');
  return written.map((glob) => glob.replace(/^(!?)\.\//, '$1').replace(/\/$/, ''));
}

// Whether a folder, written from the folder of the pnpm-workspace.yaml, holds a member of its workspace. The root is always one, and with no packages listed it is the only one.
export function pnpmMembers(text: string): (folder: string) => boolean {
  const listed = compileList(globsOf(text).filter((glob) => patternProblem(glob) === null));
  return (folder) => folder === '' || listed(folder);
}
