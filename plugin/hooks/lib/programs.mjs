import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';

const WINDOWS = process.platform === 'win32';
const SEPARATOR = WINDOWS ? ';' : ':';
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

export function variableOf(env, name) {
  const key = WINDOWS ? Object.keys(env).find((k) => k.toUpperCase() === name) : name;
  return key === undefined ? undefined : env[key];
}

export function systemProgram(name) {
  return join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);
}

// Every program the hooks start inherits PATH without its relative and empty entries, which name the folder the program starts in: the repository.
export function absolutePath(env) {
  for (const name of Object.keys(env)) {
    if (name !== 'PATH' && !(WINDOWS && name.toUpperCase() === 'PATH')) continue;
    env[name] = (env[name] ?? '').split(SEPARATOR).filter((dir) => absoluteEntry(dir) !== null).join(SEPARATOR);
  }
}

// cmd.exe looks for a program in its current folder before PATH unless this variable is set (Microsoft's NeedCurrentDirectoryForExePathW).
export const NO_CURRENT_FOLDER = 'NoDefaultCurrentDirectoryInExePath';

// cmd.exe accepts a PATH entry written in double quotes, and the quotes are not part of the folder.
export function absoluteEntry(dir) {
  const bare = WINDOWS && dir.length >= 2 && dir.startsWith('"') && dir.endsWith('"') ? dir.slice(1, -1) : dir;
  return bare !== '' && isAbsolute(bare) ? bare : null;
}

function isProgram(path) {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    // A file that cannot be examined or run is no program to start, so the search goes on along PATH.
    return false;
  }
}

// On Windows a package manager installs a program as name.cmd beside a POSIX script called name, which Windows cannot start.
function endingsOf(env) {
  return WINDOWS ? (variableOf(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((ending) => ending !== '') : [''];
}

export function findProgram(name, env) {
  const endings = endingsOf(env);
  for (const dir of (variableOf(env, 'PATH') ?? '').split(SEPARATOR)) {
    // A relative or empty entry names the folder the program starts in, which is the repository.
    const base = absoluteEntry(dir);
    if (base === null) continue;
    const found = endings.map((ending) => join(base, name + ending.toLowerCase())).find(isProgram);
    if (found !== undefined) return found;
  }
  return null;
}

/*
 * cmdArgument and the command line built for a .cmd or .bat program copy the escaping of cross-spawn 7.0.6
 * (lib/util/escape.js and lib/parse.js, https://github.com/moxystudio/node-cross-spawn): cmd.exe reads the line
 * once, and the %* of a package manager's .cmd file reads it again. cross-spawn's licence:
 *
 * The MIT License (MIT)
 *
 * Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio>
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
export function cmdArgument(arg) {
  let quoted = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  quoted = quoted.replace(/(?=(\\+?)?)\1$/, '$1$1');
  return `"${quoted}"`.replace(CMD_META, '^$1').replace(CMD_META, '^$1');
}

export function cmdLine(program, args) {
  return `"${[normalize(program).replace(CMD_META, '^$1'), ...args.map(cmdArgument)].join(' ')}"`;
}

function startWindows(program, args, options) {
  // A detached process on Windows has no console, and the programs it starts get a console of their own instead of its pipes; taskkill ends the tree without a group.
  const windows = { ...options, env: { ...options.env, [NO_CURRENT_FOLDER]: '1' }, detached: false, windowsHide: true };
  if (!/\.(cmd|bat)$/i.test(program)) return spawn(program, args, windows);
  const shell = variableOf(options.env, 'COMSPEC') ?? systemProgram('cmd.exe');
  return spawn(shell, ['/d', '/s', '/c', cmdLine(program, args)], { ...windows, windowsVerbatimArguments: true });
}

export function startProgram([name, ...args], options) {
  const program = findProgram(name, options.env);
  if (program === null) throw Object.assign(new Error(`spawn ${name} ENOENT`), { code: 'ENOENT' });
  return WINDOWS ? startWindows(program, args, options) : spawn(program, args, options);
}

export function killGroup(pid, signal) {
  if (WINDOWS) {
    spawnSync(systemProgram('taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    // The group has already ended, so there is nothing left to stop.
  }
}
