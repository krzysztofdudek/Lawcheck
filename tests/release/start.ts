import { spawn } from 'node:child_process';

export type Env = Record<string, string | undefined>;

export interface Ended {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface Command {
  program: string;
  args: string[];
  cwd: string;
  env: Env;
  limitMs?: number;
}

export function started({ program, args, cwd, env, limitMs }: Command): Promise<Ended> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: limitMs });
    const out: Buffer[] = [];
    const errors: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => errors.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(errors).toString('utf8') }));
  });
}

// Starts a build of Lawcheck by the path of its bin. The tests give their own, which checks every run.
export type StartTool = (cli: string, run: Omit<Command, 'program'>) => Promise<Ended>;

export const startTool: StartTool = (cli, run) => started({ ...run, program: process.execPath, args: [cli, ...run.args] });
