import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitChanges, gitState, gitTop, real, tree, treeChanges } from './state.ts';
import type { GitState } from './state.ts';

export const ROOT_DIR = real(fileURLToPath(new URL('../..', import.meta.url)));

export interface Expect {
  // Inside, the tool's waits take no time; a test that proves a wait keeps the clock.
  realClock?: boolean;
  stderr?: string | RegExp;
  internal?: boolean;
  // Paths relative to the top of the work tree.
  writes?: (string | RegExp)[];
  // Paths relative to the test's temporary folder, outside the repository, that the test's own fakes write while the run lasts.
  outside?: (string | RegExp)[];
  repo?: string;
  budget?: string;
  // The folder with the schemas of another release, for a run of that release; without it a document is held to those of this checkout.
  schemas?: string;
}

// A program is a test program of this repository (the stability measurement, the agent trial, the real repositories): it reports on standard error in its own words, and invariants 2 to 5 are promises of Lawcheck's own output.
export type Kind = 'cli' | 'hook' | 'program';

export interface Start {
  kind: Kind;
  // A shell that starts the installed lawcheck by its name; without one, Node runs argv.
  shell?: { program: string; verbatim: boolean };
  argv: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  own: NodeJS.ProcessEnv;
  stdin?: string;
  args: string[];
}

export interface Observer {
  budget(): number;
  folders(): string[];
  fakes(folder: string): (string | RegExp)[];
  started(): void;
  compared(): void;
  failed(error: Error): void;
  pending(ended: Promise<unknown>): void;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function lawRoot(cwd: string, top: string): string {
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.lawcheck', 'law.yaml'))) return dir;
    if (dir === top || dirname(dir) === dir) return cwd;
  }
}

function prefixOf(dir: string, top: string): string {
  const rel = relative(top, dir).split(sep).join('/');
  return rel === '' ? '' : `${rel}/`;
}

const READERS = '\\.lawcheck/\\.local/(\\.gitignore|readers/(jvm|csharp|ruby|rust|swift))';

// The files and folders each command writes by contract: init, docs/files.md; check --review, the verdicts of docs/reviewer-rules.md; check, the reader cache of docs/files.md.
function contractWrites(start: Start, top: string): (string | RegExp)[] {
  if (start.kind === 'hook') return [];
  if (start.kind !== 'cli') return [];
  const cwd = real(start.cwd);
  const command = start.args[0];
  if (command === 'init') {
    const p = prefixOf(cwd, top);
    return [new RegExp(`^${escape(p)}\\.lawcheck/(law\\.yaml|\\.gitignore)$`), `=${p}.lawcheck/`];
  }
  if (command === 'check') {
    const p = prefixOf(lawRoot(cwd, top), top);
    const readers = new RegExp(`^${escape(p)}${READERS}$`);
    if (!start.args.includes('--review')) return [readers];
    return [new RegExp(`^${escape(p)}\\.lawcheck/(verdicts|\\.gitattributes|\\.local/\\.gitignore|\\.local/failures/[0-9a-f]{32}\\.json)$`), readers, `=${p}.lawcheck/.local/`, `=${p}.lawcheck/.local/failures/`];
  }
  return [];
}

// A rule is a path, a folder ending in / and everything in it, a pattern, or = and a folder that may appear itself, empty or not.
function allowed(path: string, rules: (string | RegExp)[]): boolean {
  return rules.some((rule) => (typeof rule !== 'string' ? rule.test(path) : rule.startsWith('=') ? rule.slice(1) === path : rule === path || (rule.endsWith('/') && path.startsWith(rule))));
}

export function inside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder + sep);
}

// A hook works in the folder its input names, or, when that is no folder of the test (cwd "/"), beside its plugin data.
function folderOf(start: Start, expect: Expect, observer: Observer | null): string {
  if (expect.repo !== undefined) return expect.repo;
  if (start.kind !== 'hook') return start.cwd;
  const candidates: string[] = [];
  try {
    const input = JSON.parse(start.stdin ?? '') as { cwd?: unknown };
    if (typeof input.cwd === 'string') candidates.push(input.cwd);
  } catch {
    candidates.push(start.cwd);
  }
  if (start.env.CLAUDE_PLUGIN_DATA) candidates.push(dirname(start.env.CLAUDE_PLUGIN_DATA));
  const existing = candidates.filter((path) => existsSync(path)).map(real);
  return existing.find((path) => observer?.folders().some((f) => inside(path, f))) ?? existing[0] ?? start.cwd;
}

export interface Scope {
  key: string;
  folder: string | null;
  top: string | null;
  runs: number;
  tree: Map<string, string> | null;
  git: GitState | null;
  writes: (string | RegExp)[];
  outside: (string | RegExp)[];
}

const scopes = new Map<string, Scope>();

// Every run folder made in this process stays known: on Windows a program the guard started may still write in one after its run.
const runFolders = new Set<string>();
// The walk of a test's folder leaves out the run folders, and the repository when it lies directly in the folder: gitState compares the repository's files, and close drops them from the folder's comparison.
const notWalked = (root: string, top: string | null) => (name: string) => runFolders.has(join(root, name)) || join(root, name) === top;

// The scope of the test's folder or repository that a run works in, shared by the runs that overlap there, and the top of the run's own repository, which can differ from the scope's when two repositories share the folder.
function scopeOf(start: Start, expect: Expect, observer: Observer | null): { scope: Scope; top: string | null } {
  const where = real(folderOf(start, expect, observer));
  const folder = observer?.folders().find((f) => inside(where, f)) ?? null;
  if (observer !== null && folder === null && !inside(where, ROOT_DIR)) throw new Error(`harness: the run works in ${where}, which is no folder of this test; make its folder with testFolder() of tests/harness/tool.ts`);
  const found = gitTop(where);
  const top = found === null || found === ROOT_DIR ? null : found;
  const key = folder ?? top ?? `run ${randomBytes(4).toString('hex')}`;
  const known = scopes.get(key);
  if (known !== undefined) return { scope: known, top };
  const scope = { key, folder, top, runs: 0, tree: folder === null ? null : tree(folder, notWalked(folder, top)), git: top === null ? null : gitState(top), writes: [], outside: [] };
  scopes.set(key, scope);
  return { scope, top };
}

export function open(start: Start, expect: Expect, observer: Observer | null): Scope {
  const { scope, top } = scopeOf(start, expect, observer);
  scope.runs++;
  if (top !== null) scope.writes.push(...contractWrites(start, top));
  scope.writes.push(...(expect.writes ?? []));
  scope.outside.push(...(expect.outside ?? []), ...(scope.folder === null ? [] : (observer?.fakes(scope.folder) ?? [])));
  return scope;
}

function repositoryProblems(top: string, git: GitState, writes: (string | RegExp)[]): [string, string][] {
  const changes = gitChanges(git, gitState(top));
  const files = changes.paths.filter((path) => !path.endsWith('/'));
  const unexpected = files.filter((path) => !allowed(path, writes));
  const folders = changes.paths
    .filter((path) => path.endsWith('/'))
    .filter((dir) => !allowed(dir, writes) && !files.some((file) => file.startsWith(dir) && allowed(file, writes)));
  // A command that sets a setting of git writes .git/config, which only a test that names it lets through.
  const parts = [...changes.parts.filter((path) => !allowed(path, writes)), ...unexpected, ...folders];
  return parts.length > 0 ? [['harness-7', `the run changed ${parts.slice(0, 10).join(', ')} in ${top}`]] : [];
}

export function close(scope: Scope): [string, string][] {
  scope.runs--;
  if (scope.runs > 0) return [];
  scopes.delete(scope.key);
  const problems: [string, string][] = scope.top !== null && scope.git !== null ? repositoryProblems(scope.top, scope.git, scope.writes) : [];
  if (scope.folder !== null && scope.tree !== null) {
    const { folder, top } = scope;
    const outside = treeChanges(scope.tree, tree(folder, notWalked(folder, top))).filter((path) => (top === null || !inside(join(folder, path), top)) && !allowed(path, scope.outside));
    if (outside.length > 0) problems.push(['harness-8', `the run changed ${outside.slice(0, 10).join(', ')} in the test's folder ${folder}, outside the repository`]);
  }
  return problems;
}

export function runFolder(base: string | null): { dir: string; home: string; temp: string } {
  const dir = real(mkdtempSync(base !== null ? join(base, '.run-') : join(tmpdir(), 'lawcheck-run-')));
  runFolders.add(dir);
  const home = join(dir, 'home');
  const temp = join(dir, 'tmp');
  mkdirSync(home);
  mkdirSync(temp);
  return { dir, home, temp };
}

// The environment of a run, with a home and a temporary folder of its own where the test names none.
export function placed(env: NodeJS.ProcessEnv, own: NodeJS.ProcessEnv, home: string, temp: string): NodeJS.ProcessEnv {
  const out = { ...env };
  const set = (names: string[], value: string) => {
    if (names.some((name) => name in own)) return;
    for (const name of names) out[name] = value;
  };
  set(['TMPDIR', 'TMP', 'TEMP'], temp);
  set(['HOME', 'USERPROFILE'], home);
  // Windows programs keep their caches under LOCALAPPDATA (the guard's PowerShell writes its startup data there), so it stays the machine's; APPDATA, where a program keeps what it was told, moves into the home.
  if (process.platform === 'win32') set(['APPDATA'], join(home, 'AppData', 'Roaming'));
  set(['XDG_CONFIG_HOME'], join(home, '.config'));
  set(['XDG_CACHE_HOME'], join(home, '.cache'));
  set(['XDG_DATA_HOME'], join(home, '.local', 'share'));
  return out;
}
