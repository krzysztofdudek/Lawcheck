import { isRunner, RUNNER_COMMANDS, runnerLine } from '../../core/settings/runners.js';
import { shWord } from '../../core/settings/shell-words.js';
import type { Hook, HookTool } from '../../steps/opening/guards.js';

// What a hook or a job starts Lawcheck with.
export interface Launcher {
  command: string;
  runner: 'global' | 'npx' | 'pnpm' | 'yarn' | 'bun';
}

export function launcherFor(config: string | null, packages: (Record<string, unknown> | null)[]): Launcher {
  const set = config === null ? null : runnerLine(config)?.value;
  if (set !== undefined && set !== null && isRunner(set)) return { runner: set, command: RUNNER_COMMANDS[set].words.join(' ') };
  const named = packages.some((manifest) => manifest !== null && namesLawcheck(manifest));
  const runner = named ? 'npx' : 'global';
  return { runner, command: RUNNER_COMMANDS[runner].words.join(' ') };
}

export function namesLawcheck(manifest: Record<string, unknown>): boolean {
  return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].some((key) => {
    const list = manifest[key];
    return typeof list === 'object' && list !== null && Object.hasOwn(list, 'lawcheck');
  });
}

export interface Judged {
  launcher: Launcher;
  // The branch a hook judges against, such as origin/main.
  base: string;
  prefix: string;
}

const HAS_BASE = 'git rev-parse --verify --quiet "$base^{commit}" > /dev/null';

// Before a commit the base is the base branch, else the last commit, else none before the first commit. It judges the files as they lie on disk.
function checkOfBase(run: string, failed: string): string[] {
  return [`if ${HAS_BASE}; then`, `  ${run} check --base "$base" || ${failed}`, 'else', `  ${run} check || ${failed}`, 'fi'];
}

function commitLines(run: string, failed: string): string[] {
  return [`${HAS_BASE} || base=HEAD`, ...checkOfBase(run, failed)];
}

// Each pushed ref but a tag and a deletion starts one check of the working tree.
function pushLines(run: string): string[] {
  return [
    'while read -r local_ref local_sha remote_ref remote_sha; do',
    '  case "$local_ref" in refs/tags/*) continue ;; esac',
    '  case "$local_sha" in *[!0]*) ;; *) continue ;; esac',
    ...checkOfBase(run, 'exit $?').map((line) => `  ${line}`),
    'done',
  ];
}

// git sets GIT_DIR for a hook of a linked worktree, and with it set, git takes the folder a command runs in for the top of the work tree.
function intoLaw(prefix: string): string[] {
  return prefix === '' ? [] : ['unset GIT_DIR GIT_WORK_TREE', `cd ${shWord(prefix)} || exit 1`];
}

export function hookScript(hook: Hook, { launcher, base, prefix }: Judged): string {
  const lines = hook === 'pre-commit' ? commitLines(launcher.command, 'exit $?') : pushLines(launcher.command);
  return ['#!/bin/sh', ...intoLaw(prefix), `base=${shWord(base)}`, ...lines, ''].join('\n');
}

export const ATTRIBUTES_TEXT = '* text eol=lf\n';

// The lines that go after what a hook holds. Under a law below the top they run in a shell of their own, which leaves the folder of the hook as it was.
export function pastedLines(hook: Hook, { launcher, base, prefix }: Judged): string[] {
  const run = launcher.command;
  const check = hook === 'pre-commit' ? commitLines(run, 'exit 1') : checkOfBase(run, 'exit 1');
  const lines = [`base=${shWord(base)}`, ...check];
  if (prefix === '') return lines;
  const enter = ['top=$(git rev-parse --show-toplevel)', 'unset GIT_DIR GIT_WORK_TREE', `cd "$top"/${shWord(prefix)} || exit 1`];
  return ['(', ...[...enter, ...lines].map((line) => `  ${line}`), ') || exit 1'];
}

// One command for a tool that wants one, run by a shell that the tool starts.
function toolCommand({ launcher, base, prefix }: Judged): string {
  const check = `${launcher.command} check --base ${shWord(base)}`;
  return prefix === '' ? check : `cd ${shWord(prefix)} && ${check}`;
}

// What a lefthook file holds under the hook already: nothing, a map of commands or a list of jobs.
export type Held = 'nothing' | 'hook' | 'commands' | 'jobs';

function lefthookLines(hook: Hook, command: string, held: Held): string[] {
  if (held === 'jobs') return ['    - name: lawcheck', `      run: ${command}`];
  const lines = [`${hook}:`, '  commands:', '    lawcheck:', `      run: ${command}`];
  return held === 'nothing' ? lines : lines.slice(held === 'hook' ? 1 : 2);
}

export function toolLines(tool: HookTool, hook: Hook, judged: Judged, held: Held = 'nothing'): string[] {
  if (tool === 'husky') return pastedLines(hook, judged);
  const command = toolCommand(judged);
  if (tool === 'lefthook') return lefthookLines(hook, command, held);
  const entry = judged.prefix === '' ? command : `sh -c ${shWord(command)}`;
  return [
    '  - repo: local',
    '    hooks:',
    '      - id: lawcheck',
    '        name: lawcheck',
    `        entry: ${entry}`,
    '        language: system',
    '        pass_filenames: false',
    '        always_run: true',
    ...(hook === 'pre-push' ? ['        stages: [pre-push]'] : []),
  ];
}
