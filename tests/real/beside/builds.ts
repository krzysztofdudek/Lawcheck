import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CannotRun, run } from './repositories.ts';

export interface Package {
  version: string;
  // One text for one content: two packages of the same version can hold different code.
  content: string;
}

export interface Build extends Package {
  name: string;
  // The command line that starts it, before the words of the command.
  start: string[];
}

const VERSION = /^(?:latest|\d+\.\d+\.\d+(?:-[\w.]+)?)$/;

// What npm installs: a version published there, or a package file that npm pack made.
function packageOf(given: string): string {
  if (VERSION.test(given)) return `lawcheck@${given}`;
  const file = resolve(given);
  if (!existsSync(file) || !statSync(file).isFile()) throw new CannotRun(`${given} is no version of Lawcheck and no package file`);
  return file;
}

export function packageIn(folder: string): Package {
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((path) => statSync(join(folder, path)).isFile());
  const hash = createHash('sha256');
  for (const path of files.sort()) hash.update(`${path}\0${createHash('sha256').update(readFileSync(join(folder, path))).digest('hex')}\n`);
  const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string };
  return { version, content: hash.digest('hex').slice(0, 12) };
}

export const introduced = (old: Package, candidate: Package) => `old: ${old.version} (content ${old.content}), candidate: ${candidate.version} (content ${candidate.content})`;

export function samePackage(old: Package, candidate: Package): string[] {
  return old.content === candidate.content ? [`the old version and the candidate are the same package, ${old.version}, so this run says nothing about a change`] : [];
}

export function installed(given: string, name: string, folder: string): Build {
  const wanted = packageOf(given);
  mkdirSync(folder, { recursive: true });
  run('npm', ['install', '--prefix', folder, '--no-audit', '--no-fund', '--ignore-scripts', '--loglevel=error', wanted], folder);
  const own = join(folder, 'node_modules', 'lawcheck');
  return { name, ...packageIn(own), start: [process.execPath, join(own, 'dist', 'bin.cjs')] };
}
