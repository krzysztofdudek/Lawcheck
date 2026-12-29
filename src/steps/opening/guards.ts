import { isAbsolute, join, relative, resolve } from 'node:path';
import type { DiskDoor } from '../../core/doors/disk.js';
import type { RunTools } from './run-tools.js';

// What runs lawcheck check by itself in a repository: a git hook, a hook tool, or a job in CI.
export type Hook = 'pre-commit' | 'pre-push';

export type HookTool = 'husky' | 'lefthook' | 'pre-commit';

export interface Repository {
  // The top of the work tree and the folder of the law, which is prefix below it.
  top: string;
  root: string;
  prefix: string;
  // The scripts of the package.json files at the law and at the top.
  scripts: Record<string, string>;
}

// Where a hook that runs the check can go, when none runs it now.
export type Spot =
  | { kind: HookTool; file: string }
  // A folder of hooks that the user or the machine set, which setting one for this repository would switch off.
  | { kind: 'theirs'; folder: string; file: string }
  // A file that is there, which only the person changes.
  | { kind: 'file'; file: string }
  // No file yet: full is where to write it, and configure says whether git has to be told its folder.
  | { kind: 'write'; full: string; file: string; configure: boolean };

export type HookState =
  | { state: 'on'; file: string }
  // The file runs the check, and git here does not run the file.
  | { state: 'idle'; file: string; fix: string; full: string; configure: boolean }
  | { state: 'off'; spot: Spot };

export type CiState = { state: 'on'; file: string } | { state: 'off' };

export const OWN_FOLDER = '.githooks';

const GIT_HOOKS = [
  'applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit',
  'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'post-rewrite', 'pre-auto-gc', 'post-index-change', 'reference-transaction', 'sendemail-validate', 'fsmonitor-watchman',
];

const LEFTHOOK = ['lefthook', '.lefthook', '.config/lefthook'].flatMap((name) => ['yml', 'yaml', 'toml', 'json', 'jsonc'].map((end) => `${name}.${end}`));
const PRE_COMMIT = '.pre-commit-config.yaml';

const CI_FILES = ['.gitlab-ci.yml', 'azure-pipelines.yml'];
export const WORKFLOWS = '.github/workflows';

const CALL = /(^|[\s"'`/=:])lawcheck(@[\w.^~-]+)?(\.cmd)?["']?[ \t]+check($|[\s"';&|])/;
const SCRIPT = /(?:^|[\s"'`;&|(])(?:npm|pnpm|yarn|bun)(?:[ \t]+run)?[ \t]+([\w:.-]+)/g;

function commandsOf(text: string): string[] {
  return text.split('\n').filter((line) => !line.trimStart().startsWith('#'));
}

// Whether a line of the text runs lawcheck check, by itself or through a script of the project.
function calls(text: string, scripts: Record<string, string>): boolean {
  return commandsOf(text).some((line) => {
    if (CALL.test(line)) return true;
    return [...line.matchAll(SCRIPT)].some(([, name]) => Object.hasOwn(scripts, name ?? '') && CALL.test(scripts[name ?? ''] ?? ''));
  });
}

// Whether the check of the text is the one of this law: a law below the top is named by the folder the text goes to, and one at the top needs no other folder.
export function covers(text: string, { prefix, scripts }: Repository): boolean {
  if (!calls(text, scripts)) return false;
  const commands = commandsOf(text);
  if (prefix !== '') return commands.some((line) => line.includes(prefix));
  return !commands.some((line) => /(^|[;&(]|\|\|)\s*cd\s+["']?[\w.]/.test(line) || /^\s*(working-directory|root):/.test(line));
}

export function textAt(disk: DiskDoor, path: string): string | null {
  return disk.fileNow(path)?.toString('utf8') ?? null;
}

export function shownIn(top: string, full: string): string {
  const inside = relative(top, full).split('\\').join('/');
  return inside === '' || inside.startsWith('../') || isAbsolute(inside) ? full.split('\\').join('/') : inside;
}

export function scriptsOf(disk: DiskDoor, folders: string[]): Record<string, string> {
  const scripts: Record<string, string> = {};
  for (const folder of folders) {
    const stated = packageOf(disk, folder)?.scripts;
    for (const [name, command] of Object.entries(typeof stated === 'object' && stated !== null ? stated : {})) {
      if (typeof command === 'string') scripts[name] = command;
    }
  }
  return scripts;
}

export function repositoryOf({ git, disk }: Pick<RunTools, 'git' | 'disk'>, root: string): Repository {
  const top = disk.realPath(git.workTreeTop(root));
  const prefix = git.showPrefix(root).replace(/\/$/, '');
  return { top, root, prefix, scripts: scriptsOf(disk, [top, root]) };
}

export function packageOf(disk: DiskDoor, folder: string): Record<string, unknown> | null {
  const text = textAt(disk, join(folder, 'package.json'));
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? { ...value } : null;
  } catch {
    // A package.json that is no JSON names no script and no dependency.
    return null;
  }
}

interface Tooled {
  tool: HookTool;
  file: string;
}

function toolOf(disk: DiskDoor, top: string, hook: Hook): Tooled | null {
  if (disk.isFolder(join(top, '.husky'))) return { tool: 'husky', file: `.husky/${hook}` };
  const lefthook = LEFTHOOK.find((name) => disk.isThere(join(top, name)));
  if (lefthook !== undefined) return { tool: 'lefthook', file: lefthook };
  return disk.isThere(join(top, PRE_COMMIT)) ? { tool: 'pre-commit', file: PRE_COMMIT } : null;
}

const INSTALL: Record<HookTool, string> = { husky: 'npm install', lefthook: 'lefthook install', 'pre-commit': 'pre-commit install' };

function installOf(tool: HookTool, hook: Hook): string {
  return tool === 'pre-commit' && hook === 'pre-push' ? 'pre-commit install --hook-type pre-push' : INSTALL[tool];
}

// The part of a lefthook or pre-commit file that belongs to the hook: for lefthook its own top key, and for pre-commit the whole file, whose stages say which hook.
function partOf(text: string, tool: HookTool, hook: Hook): string {
  const lines = text.split('\n');
  if (tool === 'pre-commit') return hook === 'pre-commit' || /pre-push|\bpush\b/.test(text) ? text : '';
  if (tool !== 'lefthook' || !lines.some((line) => /^[\w-]+:/.test(line))) return text;
  const start = lines.findIndex((line) => line.startsWith(`${hook}:`));
  if (start < 0) return '';
  const end = lines.findIndex((line, index) => index > start && /^[\w-]+:/.test(line));
  return lines.slice(start, end < 0 ? lines.length : end).join('\n').replace(/^([ \t]*)(?:- )?(?:run|entry):[ \t]*/gm, '$1');
}

interface Asked {
  repository: Repository;
  hook: Hook;
}

// pre-commit writes its command as entry:, which the check of the text reads as a command once the key is gone.
function toolState({ git, disk }: Pick<RunTools, 'git' | 'disk'>, { repository, hook }: Asked, { tool, file }: Tooled): HookState {
  const { top } = repository;
  const text = textAt(disk, join(top, file));
  const part = text === null ? '' : partOf(text, tool, hook).replace(/^([ \t]*)(?:- )?(?:run|entry):[ \t]*/gm, '$1');
  if (!covers(part, repository)) return { state: 'off', spot: { kind: tool, file } };
  const folder = resolve(top, git.hooksFolder(top));
  const installed = tool === 'husky' ? shownIn(top, folder).startsWith('.husky') : disk.isRunnable(join(folder, hook));
  return installed ? { state: 'on', file } : { state: 'idle', file, fix: installOf(tool, hook), full: join(top, file), configure: false };
}

function ownFolderState(disk: DiskDoor, { repository, hook }: Asked): HookState {
  const file = `${OWN_FOLDER}/${hook}`;
  const full = join(repository.top, OWN_FOLDER, hook);
  if (!disk.isThere(full)) return { state: 'off', spot: { kind: 'write', full, file, configure: true } };
  if (!covers(textAt(disk, full) ?? '', repository)) return { state: 'off', spot: { kind: 'file', file } };
  return { state: 'idle', file, fix: `lawcheck guard ${hook === 'pre-commit' ? 'commit' : 'push'}`, full, configure: true };
}

// A file git reads and does not start, for want of its executable bit.
function notRunnable({ repository }: Asked, full: string, file: string): HookState {
  return { state: 'idle', file, fix: `chmod +x ${shownIn(repository.top, full)}`, full, configure: false };
}

function gitState({ git, disk }: Pick<RunTools, 'git' | 'disk'>, asked: Asked, folder: string): HookState {
  const { repository: { top }, hook } = asked;
  const setting = git.hooksSetting(top);
  const full = join(folder, hook);
  const file = shownIn(top, full);
  if (setting !== null && !setting.own) return { state: 'off', spot: { kind: 'theirs', folder: setting.value, file } };
  if (setting === null) {
    const active = GIT_HOOKS.filter((name) => disk.isRunnable(join(folder, name)));
    if (active.length > 0) return { state: 'off', spot: { kind: 'file', file } };
    return ownFolderState(disk, asked);
  }
  if (!disk.isThere(full)) return { state: 'off', spot: { kind: 'write', full, file, configure: false } };
  return covers(textAt(disk, full) ?? '', asked.repository) ? notRunnable(asked, full, file) : { state: 'off', spot: { kind: 'file', file } };
}

export function hookState(tools: Pick<RunTools, 'git' | 'disk'>, repository: Repository, hook: Hook): HookState {
  const { git, disk } = tools;
  const asked = { repository, hook };
  const folder = resolve(repository.top, git.hooksFolder(repository.top));
  const full = join(folder, hook);
  if (disk.isRunnable(full) && covers(textAt(disk, full) ?? '', repository)) return { state: 'on', file: shownIn(repository.top, full) };
  const tool = toolOf(disk, repository.top, hook);
  return tool === null ? gitState(tools, asked, folder) : toolState(tools, asked, tool);
}

function workflowsOf(disk: DiskDoor, top: string): string[] {
  if (!disk.isFolder(join(top, WORKFLOWS))) return [];
  return disk.folderFiles(top, WORKFLOWS).map(({ path }) => path).filter((path) => /\.ya?ml$/.test(path)).sort();
}

export function ciState(disk: DiskDoor, repository: Repository): CiState {
  const { top } = repository;
  for (const file of [...workflowsOf(disk, top), ...CI_FILES]) {
    const text = textAt(disk, join(top, file));
    if (text !== null && covers(text, repository)) return { state: 'on', file };
  }
  return { state: 'off' };
}
