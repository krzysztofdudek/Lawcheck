import { version } from './adapters/own-files/package.js';
import { findProgram } from './adapters/processes/find-program.js';
import { run } from './app/run.js';
import { keys } from './keys.js';
import { runtimeNow } from './runtime.js';
import type { Runtime } from './steps/opening/environment.js';
import type { Command, Result } from './steps/running/command.js';
import { doors } from './thread.js';

export interface ProgramContext {
  cwd: string;
  env: NodeJS.ProcessEnv;
  warn?: (line: string) => void;
  runtime?: Runtime;
}

export async function main(argv: string[], { cwd, env, warn, runtime = runtimeNow() }: ProgramContext, check?: Command): Promise<Result> {
  keys.use(env);
  return run(argv, { cwd, doors, keys, runtime, version, programAt: (name) => findProgram(name, env), warn }, check);
}
