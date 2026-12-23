import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { correct, NAMES, questionHash, type Answered, type Reviewer } from './reviewers.ts';
import { startTool, type StartTool } from './start.ts';

export interface Result {
  version: string;
  result: 'green' | 'red';
}

export interface Projects extends Result {
  hash: string;
  repositories: number;
  differing: number;
  findings: number;
}

export interface Asked extends Answered {
  hash: string;
}

export interface Reviewers extends Result {
  asked: Partial<Record<Reviewer, Asked>>;
}

export interface Noted extends Result {
  hash: string;
  note: string;
  pages?: string[];
}

export interface Results {
  projects?: Projects;
  reviewers?: Reviewers;
  setup?: Noted;
  texts?: Noted;
}

export type Point = keyof Results;

const RESULTS = ['tests', 'release', 'results.json'];
export const SETUP = ['plugin/skills/setup', 'docs/agent-setup.md'];

export function readResults(root: string): Results {
  const path = join(root, ...RESULTS);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Results) : {};
}

export const writeResults = (root: string, results: Results): void => writeFileSync(join(root, ...RESULTS), `${JSON.stringify(results, null, 2)}\n`);

function filesUnder(root: string, path: string): string[] {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return [path];
  return readdirSync(full).flatMap((name) => filesUnder(root, `${path}/${name}`));
}

// The names and the content of every file under the paths. A path that holds nothing counts by its name, so a page that is gone changes the hash.
export function contentHash(root: string, paths: string[]): string {
  const hash = createHash('sha256');
  for (const path of [...paths].sort()) {
    const files = filesUnder(root, path).sort();
    if (files.length === 0) hash.update(`${path}\0gone\n`);
    for (const file of files) hash.update(`${file}\0${createHash('sha256').update(readFileSync(join(root, file))).digest('hex')}\n`);
  }
  return hash.digest('hex');
}

export function distHash(root: string): string {
  if (!existsSync(join(root, 'dist', 'bin.cjs'))) throw new Error('dist/ holds no build: run npm run build first');
  return contentHash(root, ['dist']);
}

const hashed = new Map<string, string>();

// A build with the same content sends the same question, so one run of the command works each out once.
export async function questionOf(root: string, reviewer: Reviewer, start: StartTool): Promise<string> {
  const key = `${reviewer} ${distHash(root)}`;
  const known = hashed.get(key);
  if (known !== undefined) return known;
  const hash = await questionHash(root, reviewer, start);
  hashed.set(key, hash);
  return hash;
}

async function reviewerProblems(root: string, entry: Reviewers, start: StartTool): Promise<string[]> {
  const found: string[] = [];
  for (const name of NAMES) {
    const asked = entry.asked?.[name];
    if (asked === undefined) found.push(`${name} was not asked`);
    else if (asked.hash !== (await questionOf(root, name, start))) found.push(`the question to ${name} or the arguments of its call changed since it was asked`);
    else if (!correct(asked)) found.push(`${name} answered ${asked.good} to the good file and ${asked.bad} to the bad one`);
  }
  return found;
}

const changed = (held: string | undefined, now: string, what: string): string[] => (held === now ? [] : [`${what} changed since it was checked`]);

// Why each entry that is there no longer speaks of this checkout. A missing entry is the caller's to name.
export async function stale(root: string, start: StartTool = startTool, results: Results = readResults(root)): Promise<Partial<Record<Point, string[]>>> {
  const { projects, reviewers, setup, texts } = results;
  return {
    ...(projects && { projects: changed(projects.hash, distHash(root), 'dist/') }),
    ...(reviewers && { reviewers: await reviewerProblems(root, reviewers, start) }),
    ...(setup && { setup: changed(setup.hash, contentHash(root, SETUP), `${SETUP.join(' or ')}`) }),
    ...(texts && { texts: changed(texts.hash, contentHash(root, texts.pages ?? []), 'a page that was read') }),
  };
}
