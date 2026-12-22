import { accessSync, constants, statSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';

export type Env = Record<string, string | undefined>;

export function variableOf(env: Env, name: string, platform: NodeJS.Platform = process.platform): string | undefined {
  if (platform !== 'win32') return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

// An absolute PATH entry, with the surrounding double quotes cmd.exe allows removed; a relative or empty entry is not one.
export function absoluteEntry(dir: string, windows: boolean): string | null {
  const bare = windows && dir.length >= 2 && dir.startsWith('"') && dir.endsWith('"') ? dir.slice(1, -1) : dir;
  return bare !== '' && (windows ? win32 : posix).isAbsolute(bare) ? bare : null;
}

function canRun(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    // stat and access throw for a file that is gone or that this user may not run, and the search goes on along PATH as a shell's would.
    return false;
  }
}

export function findProgram(name: string, env: Env, platform: NodeJS.Platform = process.platform): string | null {
  const windows = platform === 'win32';
  // On Windows a package manager installs a program as name.cmd beside a POSIX script called name, which Windows cannot start.
  const endings = windows ? (variableOf(env, 'PATHEXT', platform) ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((ending) => ending !== '') : [''];
  for (const dir of (variableOf(env, 'PATH', platform) ?? '').split(windows ? ';' : ':')) {
    // A relative or empty entry names the folder the program starts in, which is the repository.
    const base = absoluteEntry(dir, windows);
    if (base === null) continue;
    const found = endings.map((ending) => join(base, name + ending.toLowerCase())).find(canRun);
    if (found !== undefined) return found;
  }
  return null;
}

// Every program Lawcheck starts inherits PATH without its relative and empty entries, which name the folder the program starts in: the repository.
export function absolutePath(env: Env, platform: NodeJS.Platform = process.platform): void {
  const windows = platform === 'win32';
  const separator = windows ? ';' : ':';
  for (const name of Object.keys(env)) {
    if (name !== 'PATH' && !(windows && name.toUpperCase() === 'PATH')) continue;
    env[name] = (env[name] ?? '').split(separator).filter((dir) => absoluteEntry(dir, windows) !== null).join(separator);
  }
}
