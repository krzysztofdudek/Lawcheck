import { spawn } from 'node:child_process';
import type { ChildProcess, ChildProcessWithoutNullStreams, SpawnOptions } from 'node:child_process';
import { join, normalize } from 'node:path';
import { variableOf } from './find-program.js';
import type { Env } from './find-program.js';

export type PipedProgram = ChildProcessWithoutNullStreams;

const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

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
export function cmdArgument(arg: string): string {
  let quoted = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  quoted = quoted.replace(/(?=(\\+?)?)\1$/, '$1$1');
  return `"${quoted}"`.replace(CMD_META, '^$1').replace(CMD_META, '^$1');
}

export function cmdLine(program: string, args: string[]): string {
  return `"${[normalize(program).replace(CMD_META, '^$1'), ...args.map(cmdArgument)].join(' ')}"`;
}

export function systemProgram(env: Env, name: string): string {
  return join(env.SystemRoot ?? 'C:\\Windows', 'System32', name);
}

export function powershell(env: Env): string {
  return systemProgram(env, 'WindowsPowerShell\\v1.0\\powershell.exe');
}

// cmd.exe looks for a program in its current folder before PATH unless this variable is set (Microsoft's NeedCurrentDirectoryForExePathW).
export const NO_CURRENT_FOLDER = 'NoDefaultCurrentDirectoryInExePath';

export function startProgram(program: string, args: string[], options: SpawnOptions & { env: Env }): ChildProcess {
  if (process.platform !== 'win32') return spawn(program, args, options);
  // A detached process on Windows has no console, and the programs it starts get a console of their own instead of its pipes; killTree ends the tree without a group.
  const windows = { ...options, env: { ...options.env, [NO_CURRENT_FOLDER]: '1' }, detached: false, windowsHide: true };
  if (!/\.(cmd|bat)$/i.test(program)) return spawn(program, args, windows);
  const shell = variableOf(options.env, 'COMSPEC') ?? systemProgram(options.env, 'cmd.exe');
  return spawn(shell, ['/d', '/s', '/c', cmdLine(program, args)], { ...windows, windowsVerbatimArguments: true });
}

export function withTemp(env: Env, temp: string): Env {
  return { ...Object.fromEntries(Object.entries(env).filter(([name]) => !/^(TMP|TEMP)$/i.test(name))), TMP: temp, TEMP: temp };
}
