import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT } from '../harness/sets.ts';
import { installed, type Build } from '../real/beside/builds.ts';
import { compareProjects } from './projects.ts';
import { askReal, correct, missing, NAMES } from './reviewers.ts';
import { startTool, type Env, type StartTool } from './start.ts';
import { contentHash, distHash, questionOf, readResults, SETUP, stale, writeResults, type Noted, type Point, type Results, type Reviewers } from './results.ts';

export const USAGE = `usage: node tests/release/points.ts
         says which of the four points have to be repeated and why, and runs nothing
       node tests/release/points.ts run [--repo <path>]... [--old <version or package file>] [--allowed <file>] [--again]
         compares the last release with the build of this checkout on each repository named, and asks each reviewer
         that is set up, and was not asked since its question changed, two questions; needs npm run build first
       node tests/release/points.ts setup green|red --note <text>
       node tests/release/points.ts texts green|red --note <text> --page <path>...
         writes down what a person or an agent found; a note is public, so it names no path, address or person
Reviewers: claude-code and codex are programs on PATH, signed in. For ollama, anthropic, openai and openai-compatible set
LAWCHECK_RELEASE_<NAME>_ENDPOINT, _MODEL and, but for ollama, _KEY. LAWCHECK_RELEASE_CLAUDE_CODE_MODEL and _CODEX_MODEL are optional.`;

const POINTS: Point[] = ['projects', 'reviewers', 'setup', 'texts'];
const HOW: Record<Point, string> = {
  projects: 'run --repo <path> for each repository',
  reviewers: 'run',
  setup: 'run the eight conversations, then setup green|red --note',
  texts: 'have the pages read, then texts green|red --note --page',
};
const NOTE_MOST = 200;
const PRIVATE = /[\\/@]|\d+\.\d+\.\d+\.\d+/;

export interface Given {
  root: string;
  env: Env;
  say: (line: string) => void;
  // Stands in for the install of the released version from npm.
  released?: (old: string, folder: string) => Build;
  start?: StartTool;
}

const versionOf = (root: string): string => JSON.parse(contentOf(root, 'package.json')).version as string;
const contentOf = (root: string, path: string): string => readFileSync(join(root, path), 'utf8');

// Why a point has to be repeated, or carried to this version; nothing when it holds.
function reasons(point: Point, results: Results, changes: string[], version: string): string[] {
  const entry = results[point];
  if (entry === undefined) return ['it was never written down'];
  const found = [...changes];
  if (entry.result !== 'green' && found.length === 0) found.push('its result is red');
  if (entry.version !== version && found.length === 0) found.push(`its result is of ${entry.version}; run carries it to ${version}, since nothing it checked changed`);
  return found;
}

async function status({ root, say, start }: Given): Promise<number> {
  const results = readResults(root);
  const changes = await stale(root, start, results);
  const version = versionOf(root);
  let open = 0;
  for (const point of POINTS) {
    const why = reasons(point, results, changes[point] ?? [], version);
    if (why.length > 0) open++;
    say(why.length === 0 ? `${point}: holds` : `${point}: repeat (${HOW[point]}), because ${why.join('; ')}`);
  }
  return open === 0 ? 0 : 1;
}

async function askReviewers({ root, env, say, start = startTool }: Given, held: Reviewers | undefined, again: boolean): Promise<Reviewers> {
  const asked: Reviewers['asked'] = {};
  for (const name of NAMES) {
    const before = held?.asked[name];
    const lacking = missing(name, env);
    if (lacking !== null && before === undefined) {
      say(`${name}: not asked, ${lacking}`);
      continue;
    }
    const hash = await questionOf(root, name, start);
    if (!again && before !== undefined && before.hash === hash && correct(before)) {
      asked[name] = before;
      say(`${name}: asked already, and nothing it was asked changed`);
      continue;
    }
    if (lacking !== null) {
      say(`${name}: not asked, ${lacking}`);
      continue;
    }
    const { answered, said } = await askReal({ root, reviewer: name, env, start });
    asked[name] = { hash, ...answered };
    say(`${name}: ${answered.good} to the good file, ${answered.bad} to the bad one${said === '' ? '' : ` (${said})`}`);
  }
  const green = NAMES.every((name) => asked[name] !== undefined && correct(asked[name]));
  return { version: versionOf(root), result: green ? 'green' : 'red', asked };
}

export interface RunOptions {
  repositories: string[];
  old: string;
  allowed: string | undefined;
  again: boolean;
}

// An entry that no repository or person is needed for goes to this version when what it checked is the same.
async function carried(results: Results, { root, start }: Given): Promise<void> {
  const changes = await stale(root, start, results);
  const version = versionOf(root);
  for (const point of ['projects', 'setup', 'texts'] as const) {
    const entry = results[point];
    if (entry !== undefined && entry.result === 'green' && changes[point]!.length === 0) entry.version = version;
  }
}

export async function runPoints(given: Given, { repositories, old, allowed, again }: RunOptions): Promise<number> {
  const { root, say } = given;
  const results = readResults(root);
  if (repositories.length > 0) {
    const hash = distHash(root);
    const install = given.released ?? ((version: string, folder: string) => installed(version, 'old', folder));
    results.projects = { version: versionOf(root), hash, ...(await compareProjects({ root, repositories, released: (folder) => install(old, folder), allowed, env: given.env, start: given.start ?? startTool, say })) };
    writeResults(root, results);
  }
  results.reviewers = await askReviewers(given, results.reviewers, again);
  await carried(results, given);
  writeResults(root, results);
  return status(given);
}

export interface Note {
  point: 'setup' | 'texts';
  result: string;
  note: string | undefined;
  pages: string[];
}

export function writeNote({ root, say }: Given, { point, result, note, pages }: Note): number {
  if (result !== 'green' && result !== 'red') throw new Error('the result is green or red');
  if (note === undefined || note.trim() === '') throw new Error('it needs a --note');
  if (note.length > NOTE_MOST || PRIVATE.test(note)) throw new Error(`a note holds at most ${NOTE_MOST} characters and no /, \\, @ or address: the repository is public`);
  if (point === 'texts' && pages.length === 0) throw new Error('texts needs each page that was read, with --page');
  if (point === 'setup' && pages.length > 0) throw new Error('setup takes no --page');
  const lost = pages.find((page) => page.startsWith('/') || page.includes('..') || !existsSync(join(root, page)));
  if (lost !== undefined) throw new Error(`there is no page ${lost} in this checkout; name each from its root`);
  const hashed = point === 'setup' ? SETUP : pages;
  const entry: Noted = { version: versionOf(root), result, hash: contentHash(root, hashed), note, ...(point === 'texts' && { pages: [...pages].sort() }) };
  const results = readResults(root);
  results[point] = entry;
  writeResults(root, results);
  say(`${point}: written as ${result}`);
  return 0;
}

export async function main(argv: string[], given: Given): Promise<number> {
  const options = { repo: { type: 'string', multiple: true }, old: { type: 'string' }, allowed: { type: 'string' }, again: { type: 'boolean' }, note: { type: 'string' }, page: { type: 'string', multiple: true } } as const;
  const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true });
  const [command, result, ...more] = positionals;
  if (command === undefined && argv.length === 0) return status(given);
  if (command === 'run' && result === undefined) return runPoints(given, { repositories: values.repo ?? [], old: values.old ?? 'latest', allowed: values.allowed, again: values.again ?? false });
  if ((command === 'setup' || command === 'texts') && result !== undefined && more.length === 0) return writeNote(given, { point: command, result, note: values.note, pages: values.page ?? [] });
  throw new Error('knows no such words');
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const say = (line: string) => void process.stdout.write(`${line}\n`);
  try {
    process.exitCode = await main(process.argv.slice(2), { root: ROOT, env: process.env, say });
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n${USAGE}\n`);
    process.exitCode = 2;
  }
}
