import { isAbsolute, join, posix, relative, resolve } from 'node:path';
import type { Barrier, DiskDoor } from '../../core/doors/disk.js';
import { ciRead, lefthookRead, NONE, preCommitRead, readShell } from '../../core/settings/guard-shapes.js';
import type { CiKind, Read } from '../../core/settings/guard-shapes.js';
import { named } from '../../core/text/escapes.js';
import { shWord } from '../../core/settings/hook-texts.js';
import type { Hook, HookTool } from '../../core/settings/hook-texts.js';
import type { RunTools } from './run-tools.js';

// What runs lawcheck check by itself in a repository: a git hook, a hook tool, or a job in CI.
export type { Hook, HookTool };

export interface Repository {
  // The top of the work tree and the folder of the law, which is prefix below it.
  top: string;
  root: string;
  prefix: string;
  // The folder the command was run in, below the top.
  from: string;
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
  // A folder of hooks that core.hooksPath names and git cannot read, so it runs no hook and none can be written.
  | { kind: 'blocked'; folder: string; barrier: Barrier; own: boolean }
  // No file yet: full is where to write it, and configure says whether git has to be told its folder.
  | { kind: 'write'; full: string; file: string; configure: boolean };

export type HookState =
  | { state: 'on'; file: string }
  // The file runs the check, and git here does not run the file.
  | { state: 'idle'; file: string; fix: string; full: string; configure: boolean }
  | { state: 'off'; spot: Spot; unsure: Unsure | null };

// A file that may run the check: nobody can tell from the line.
export interface Unsure {
  file: string;
  line: string;
}

export type CiState = { state: 'on'; file: string } | { state: 'off'; unsure: Unsure | null };

export const OWN_FOLDER = '.githooks';

const GIT_HOOKS = [
  'applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit',
  'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'post-rewrite', 'pre-auto-gc', 'post-index-change', 'reference-transaction', 'sendemail-validate', 'fsmonitor-watchman',
];

const LEFTHOOK = ['lefthook', '.lefthook', '.config/lefthook'].flatMap((name) => ['yml', 'yaml', 'toml', 'json', 'jsonc'].map((end) => `${name}.${end}`));
const PRE_COMMIT = '.pre-commit-config.yaml';

const CI_FILES: [string, CiKind][] = [['.gitlab-ci.yml', 'gitlab'], ['azure-pipelines.yml', 'azure']];
export const WORKFLOWS = '.github/workflows';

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

// A file of the work tree as a shell in the folder of the command takes it.
export function typed({ from }: Repository, file: string): string {
  return shWord(isAbsolute(file) ? file : posix.relative(from, file));
}

export function repositoryOf({ git, disk }: Pick<RunTools, 'git' | 'disk'>, root: string, cwd: string): Repository {
  const top = disk.realPath(git.workTreeTop(root));
  const prefix = git.showPrefix(root).replace(/\/$/, '');
  const from = git.showPrefix(cwd).replace(/\/$/, '');
  return { top, root, prefix, from, scripts: scriptsOf(disk, [top, root]) };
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
  const lefthook = LEFTHOOK.find((name) => disk.isSeen(join(top, name)));
  if (lefthook !== undefined) return { tool: 'lefthook', file: lefthook };
  return disk.isSeen(join(top, PRE_COMMIT)) ? { tool: 'pre-commit', file: PRE_COMMIT } : null;
}

const INSTALL: Record<HookTool, string> = { husky: 'npm install', lefthook: 'lefthook install', 'pre-commit': 'pre-commit install' };

function installOf(tool: HookTool, hook: Hook): string {
  return tool === 'pre-commit' && hook === 'pre-push' ? 'pre-commit install --hook-type pre-push' : INSTALL[tool];
}

interface Asked {
  repository: Repository;
  hook: Hook;
}

// A hook file of git or husky is a shell text that starts at the top of the work tree.
function inShell(text: string | null, { repository, hook }: Asked, errexit = false): Read {
  return text === null ? NONE : readShell(text, repository, { place: hook, folder: '', errexit });
}

function toolRead(text: string, asked: Asked, { tool }: Tooled): Read {
  const { repository, hook } = asked;
  if (tool === 'husky') return inShell(text, asked, true);
  return tool === 'lefthook' ? lefthookRead(text, hook, repository) : preCommitRead(text, hook, repository);
}

const unsureOf = (read: Read, file: string): Unsure | null => (read.state === 'unknown' ? { file, line: read.line } : null);

// What the hook of a tool writes into git's folder names the tool; any other hook there does not start it.
const STARTS: Record<Exclude<HookTool, 'husky'>, RegExp> = { lefthook: /lefthook/, 'pre-commit': /pre-commit\.com|pre_commit/ };

function toolState({ git, disk }: Pick<RunTools, 'git' | 'disk'>, asked: Asked, tooled: Tooled): HookState {
  const { repository: { top }, hook } = asked;
  const { tool, file } = tooled;
  const text = textAt(disk, join(top, file));
  const read = text === null ? NONE : toolRead(text, asked, tooled);
  if (read.state !== 'runs') return { state: 'off', spot: { kind: tool, file }, unsure: unsureOf(read, file) };
  const folder = resolve(top, git.hooksFolder(top));
  const full = join(folder, hook);
  const started = (starts: RegExp): boolean => disk.isRunnable(full) && starts.test(textAt(disk, full) ?? '');
  const installed = tool === 'husky' ? shownIn(top, folder).startsWith('.husky') : started(STARTS[tool]);
  return installed ? { state: 'on', file } : { state: 'idle', file, fix: installOf(tool, hook), full: join(top, file), configure: false };
}

function off(spot: Spot, unsure: Unsure | null = null): HookState {
  return { state: 'off', spot, unsure };
}

// A hook file that is there and, for all that can be told, does not run the check.
function offByFile(read: Read, file: string): HookState {
  return off({ kind: 'file', file }, unsureOf(read, file));
}

function ownFolderState(disk: DiskDoor, asked: Asked): HookState {
  const { repository, hook } = asked;
  const file = `${OWN_FOLDER}/${hook}`;
  const full = join(repository.top, OWN_FOLDER, hook);
  if (!disk.isSeen(full)) return off({ kind: 'write', full, file, configure: true });
  const read = inShell(textAt(disk, full), asked);
  if (read.state !== 'runs') return offByFile(read, file);
  return { state: 'idle', file, fix: `lawcheck guard ${hook === 'pre-commit' ? 'commit' : 'push'}`, full, configure: true };
}

// A file git reads and does not start, for want of its executable bit.
function notRunnable({ repository }: Asked, full: string, file: string): HookState {
  return { state: 'idle', file, fix: `chmod +x ${typed(repository, shownIn(repository.top, full))}`, full, configure: false };
}

function gitState({ git, disk }: Pick<RunTools, 'git' | 'disk'>, asked: Asked, folder: string): HookState {
  const { repository: { top }, hook } = asked;
  const setting = git.hooksSetting(top);
  const full = join(folder, hook);
  const file = shownIn(top, full);
  const barrier = setting === null ? null : disk.barrierTo(folder);
  if (setting !== null && barrier !== null) return off({ kind: 'blocked', folder: setting.value, barrier, own: setting.own });
  const read = inShell(textAt(disk, full), asked);
  if (setting !== null && !setting.own) return off({ kind: 'theirs', folder: setting.value, file }, unsureOf(read, file));
  if (setting === null) {
    const active = GIT_HOOKS.filter((name) => disk.isRunnable(join(folder, name)));
    return active.length > 0 ? offByFile(read, file) : ownFolderState(disk, asked);
  }
  if (!disk.isThere(full)) return off({ kind: 'write', full, file, configure: false });
  return read.state === 'runs' ? notRunnable(asked, full, file) : offByFile(read, file);
}

const BARRIERS: Record<Barrier, string> = {
  'no-folder': 'a folder this worktree does not have',
  dangling: 'a folder behind a link to nothing',
  denied: 'a folder you may not open',
};

export function blockedSaid({ folder, barrier, own }: Extract<Spot, { kind: 'blocked' }>): string {
  const by = own ? '' : ', set for you or this machine,';
  return `core.hooksPath${by} names ${named(folder)}, ${BARRIERS[barrier]}, so git runs no hook here`;
}

export function hookState(tools: Pick<RunTools, 'git' | 'disk'>, repository: Repository, hook: Hook): HookState {
  const { git, disk } = tools;
  const asked = { repository, hook };
  const folder = resolve(repository.top, git.hooksFolder(repository.top));
  const full = join(folder, hook);
  if (disk.isRunnable(full) && inShell(textAt(disk, full), asked).state === 'runs') return { state: 'on', file: shownIn(repository.top, full) };
  const tool = toolOf(disk, repository.top, hook);
  return tool === null ? gitState(tools, asked, folder) : toolState(tools, asked, tool);
}

function workflowsOf(disk: DiskDoor, top: string): string[] {
  if (!disk.isFolder(join(top, WORKFLOWS))) return [];
  return disk.folderFiles(top, WORKFLOWS).map(({ path }) => path).filter((path) => /\.ya?ml$/.test(path)).sort();
}

export function ciState(disk: DiskDoor, repository: Repository): CiState {
  const { top } = repository;
  let unsure: Unsure | null = null;
  const files: [string, CiKind][] = [...workflowsOf(disk, top).map((file): [string, CiKind] => [file, 'github']), ...CI_FILES];
  for (const [file, kind] of files) {
    const text = textAt(disk, join(top, file));
    if (text === null) continue;
    const read = ciRead(kind, text, repository);
    if (read.state === 'runs') return { state: 'on', file };
    unsure ??= unsureOf(read, file);
  }
  return { state: 'off', unsure };
}
