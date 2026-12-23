import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { Entry } from './run.ts';

// What every entry stands on: the harness and the versions of what is built and run. The shard plan of the harness is read by CI alone, and every new test file changes it.
const OF_ALL = /^(?:tests\/harness\/(?!shards\.json$)|package-lock\.json$|(?:.*\/)?tsconfig[^/]*\.json$)/;

const RELATIVE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew URL\(\s*)['"](\.\.?\/[^'"$]+)['"]/g;

function git(root: string, args: string[]): string {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

// The paths that differ between the base and the working tree, which is what the run copies.
function changedPaths(root: string, base: string): Set<string> {
  const listed = (args: string[]) => git(root, args).split('\0').filter(Boolean);
  return new Set([...listed(['diff', '--name-only', '--no-renames', '--relative', '-z', base, '--']), ...listed(['ls-files', '--others', '--exclude-standard', '-z'])]);
}

function baseEntries(root: string, base: string, list: string): Map<string, string> {
  let text: string;
  try {
    text = git(root, ['show', `${base}:./${list}`]);
  } catch {
    // A base without the list: every entry is new.
    return new Map();
  }
  return new Map((JSON.parse(text) as Entry[]).map((entry) => [entry.id, JSON.stringify(entry)]));
}

// The test file and every file under tests/ it reaches by an import or a new URL. A file the change removed is listed all the same.
function reached(root: string, testFile: string): string[] {
  const seen = new Set([testFile]);
  for (const path of seen) {
    let text: string;
    try {
      text = readFileSync(join(root, path), 'utf8');
    } catch {
      continue;
    }
    for (const [, specifier] of text.matchAll(RELATIVE)) {
      const found = posix.join(posix.dirname(path), specifier!);
      if (found.startsWith('tests/')) seen.add(found);
    }
  }
  return [...seen];
}

export interface Chosen {
  run: Entry[];
  left: number;
  // The changed path every entry stands on, when there is one.
  all: string | null;
}

export interface Since {
  root: string;
  base: string;
  list: string;
  findTest: (dir: string, id: string) => string | null;
}

export function changedSince({ root, base, list, findTest }: Since, entries: Entry[]): Chosen {
  const changed = changedPaths(root, base);
  const all = [...changed].find((path) => OF_ALL.test(path)) ?? null;
  if (all !== null) return { run: entries, left: 0, all };
  const before = baseEntries(root, base, list);
  const touched = (entry: Entry) => {
    if (changed.has(entry.file) || before.get(entry.id) !== JSON.stringify(entry)) return true;
    const testFile = findTest(root, entry.killedBy);
    // An entry that names no test runs, and the run says so.
    return testFile === null || reached(root, testFile).some((path) => changed.has(path));
  };
  const run = entries.filter(touched);
  return { run, left: entries.length - run.length, all: null };
}

export function said({ run, left, all }: Chosen, base: string): string {
  const total = run.length + left;
  if (all !== null) return `sabotage: all ${total} entries run, since ${all} differs from ${base} and every entry stands on it`;
  return `sabotage: ${run.length} of ${total} entries run, ${left} left out, since neither their file, their entry, their test nor a file it imports from tests/ differs from ${base}`;
}
