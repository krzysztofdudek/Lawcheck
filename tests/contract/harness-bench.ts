import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { testFolder } from '../harness/tool.ts';

export const WINDOWS = process.platform === 'win32';

export const ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  ...(WINDOWS ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT } : {}),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.com',
};

export async function inTemp(body: (dir: string) => Promise<void>): Promise<void> {
  const folder = testFolder('lawcheck-harness-');
  try {
    await body(folder.dir);
  } finally {
    folder.remove();
  }
}

export function fake(dir: string, body: string): string {
  mkdirSync(join(dir, 'fakes'), { recursive: true });
  const path = join(dir, 'fakes', `fake-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(path, ["import { appendFileSync, writeFileSync, mkdirSync } from 'node:fs';", "import { spawn, execFileSync } from 'node:child_process';", "import { join } from 'node:path';", body, ''].join('\n'));
  return path;
}

export function repository(dir: string, name = 'repo'): string {
  const repo = join(dir, name);
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  return repo;
}
