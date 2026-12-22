import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL } from '../../core/report/paths.js';
import { readWhole } from '../disk/read-file.js';
import { writing } from './errors.js';

export function textOrNull(path: string): string | null {
  try {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(readWhole(path, path));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

export function ensureLocal(root: string): string {
  const local = join(root, LOCAL);
  writing(LOCAL, () => mkdirSync(local, { recursive: true }));
  const ignore = join(local, '.gitignore');
  if (!existsSync(ignore)) writing(`${LOCAL}/.gitignore`, () => writeFileSync(ignore, '*\n'));
  return local;
}

export function hasEnded(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

const LEFT = /^(?:verdicts|probe)-(\d+)-[0-9a-f]+$/;

export function removeLeftovers(local: string): void {
  let names: string[];
  try {
    names = readdirSync(local);
  } catch {
    // Removing what earlier runs left is tidying only, and a review must not fail on a folder it cannot list.
    return;
  }
  for (const name of names) {
    const left = LEFT.exec(name);
    if (left !== null && hasEnded(Number(left[1]))) rmSync(join(local, name), { force: true });
  }
}
