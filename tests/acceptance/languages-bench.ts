import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { git, LANGUAGES_SAMPLE } from './helpers.ts';

export function makeL(dir: string): string {
  const repo = join(dir, 'l');
  cpSync(LANGUAGES_SAMPLE, repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'l');
  return repo;
}
