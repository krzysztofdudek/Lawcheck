import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { CLI, git, GIT_ENV, lawcheck, newRepository, NO_CONSOLE, write } from './helpers.ts';
import type { Run } from './helpers.ts';

export const LAW = `lawcheck: 0.1.0

rules:
  no-console:
    why: Only the command layer writes to the terminal.

types:
  library:
    paths: ["src/core/**"]
    rules: [no-console]
`;
export const RULES = { '.lawcheck/law.yaml': LAW, '.lawcheck/rules/no-console.mjs': NO_CONSOLE, 'src/core/a.ts': 'export const a = 1;\n' };
export const BREACH = 'console.log(a);\n';
export const PRE_COMMIT = '.githooks/pre-commit';
export const ATTRIBUTES = '.githooks/.gitattributes';
export const CONFIG = '.git/config';
export const HOOK_FILES = [PRE_COMMIT, ATTRIBUTES, '.githooks/', CONFIG];

// The lawcheck of the PATH of a hook: the built program, as a shim that a runner of global finds.
export function shim(dir: string, name = 'lawcheck'): string {
  const bin = join(dir, 'bin');
  write(dir, `bin/${name}`, `#!/bin/sh\nexec "${process.execPath.split('\\').join('/')}" "${CLI.split('\\').join('/')}" "$@"\n`);
  chmodSync(join(bin, name), 0o755);
  return bin;
}

export function repository(dir: string, files: Record<string, string> = {}): string {
  return newRepository(dir, { ...RULES, ...files });
}

export const withPath = (bin: string): NodeJS.ProcessEnv => ({ ...GIT_ENV, PATH: `${bin}${delimiter}${GIT_ENV.PATH ?? ''}` });

export function gitIn(repo: string, bin: string, ...args: string[]): { status: number | null; output: string } {
  const run = spawnSync('git', args, { cwd: repo, env: withPath(bin), encoding: 'utf8' });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

export const commit = (repo: string, bin: string): { status: number | null; output: string } => {
  git(repo, 'add', '-A');
  return gitIn(repo, bin, 'commit', '-q', '--allow-empty', '-m', 'change');
};

export const guard = (cwd: string, args: string[] = [], writes: (string | RegExp)[] = []): Promise<Run> => lawcheck(cwd, ['guard', ...args], {}, { expect: { writes } });
export async function switchOn(cwd: string, place = 'commit'): Promise<Run> {
  const run = await guard(cwd, [place], place === 'commit' ? HOOK_FILES : ['.githooks/pre-push', ATTRIBUTES, '.githooks/', CONFIG]);
  assert.equal(run.code, 0, run.stdout);
  return run;
}

export const head = (text: string): string => text.split('\n')[0]!;
export const hooksPath = (repo: string): string => spawnSync('git', ['config', '--local', '--get', 'core.hooksPath'], { cwd: repo, env: GIT_ENV, encoding: 'utf8' }).stdout.trim();
