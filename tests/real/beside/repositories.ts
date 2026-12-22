import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Repository {
  id: string;
  url: string;
  commit: string;
}

export const T3CODE: Repository = { id: 't3code', url: 'https://github.com/pingdotgg/t3code.git', commit: 'a39f9b57cb0e7f4e2ed817e20597ccb56ade736e' };
export const GUAVA: Repository = { id: 'guava', url: 'https://github.com/google/guava.git', commit: 'fce80fd984c8227262a63972ccc68ae6f2ad0519' };
export const NEWTONSOFT: Repository = { id: 'Newtonsoft.Json', url: 'https://github.com/JamesNK/Newtonsoft.Json.git', commit: '52fa3aef1f2cadcd3a3f874251eddc98d3efbbaa' };

const LAWS = fileURLToPath(new URL('./laws', import.meta.url));

// Something the check needs could not be had: nothing is known about the builds then, so it is no FAIL.
export class CannotRun extends Error {}

export function run(program: string, args: string[], cwd: string): string {
  const done = spawnSync(program, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  if (done.status !== 0) throw new CannotRun(`${program} ${args.join(' ')} ended with ${done.status ?? done.signal}: ${(done.stderr || done.error?.message || '').trim().split('\n').at(-1)}`);
  return done.stdout;
}

// One commit without its history, as git packs it. The name holds the commit, so a cache of another pin is never taken for this one, and only a whole fetch gets the name.
export function fetched({ id, url, commit }: Repository, cache: string): string {
  const kept = join(cache, `${id}-${commit}.git`);
  if (existsSync(kept)) return kept;
  const partial = `${kept}.${process.pid}`;
  mkdirSync(partial, { recursive: true });
  run('git', ['init', '-q', '--bare'], partial);
  run('git', ['fetch', '-q', '--depth', '1', '--no-tags', url, commit], partial);
  renameSync(partial, kept);
  return kept;
}

export interface Copy {
  repository: Repository;
  law: string;
  cache: string;
  dir: string;
}

// A working copy with the law committed on top of the pinned commit. A part that ran in the folder before may have changed a file, so the checkout writes every file anew. It borrows the objects of the cache, so making it copies no history.
export function workingCopy({ repository, law, cache, dir }: Copy): void {
  const { commit } = repository;
  const kept = fetched(repository, cache);
  mkdirSync(dir, { recursive: true });
  run('git', ['init', '-q'], dir);
  writeFileSync(join(dir, '.git', 'objects', 'info', 'alternates'), `${join(kept, 'objects')}\n`);
  writeFileSync(join(dir, '.git', 'shallow'), `${commit}\n`);
  run('git', ['checkout', '-q', '--force', '--detach', commit], dir);
  rmSync(join(dir, '.lawcheck'), { recursive: true, force: true });
  cpSync(join(LAWS, law), join(dir, '.lawcheck'), { recursive: true });
  run('git', ['add', '-A', '-f', '.lawcheck'], dir);
  run('git', ['-c', 'user.name=beside', '-c', 'user.email=beside@example.invalid', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'law'], dir);
}

// What Lawcheck keeps between runs. A run that starts without it reads every file again.
export function forget(dir: string): void {
  rmSync(join(dir, '.lawcheck', '.local'), { recursive: true, force: true });
}
