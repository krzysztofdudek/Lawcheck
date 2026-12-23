import type { ErrorItem } from '../../core/report/shapes.js';
import type { Arguments } from '../opening/args.js';
import type { Runtime } from '../opening/environment.js';
import type { RunningTools } from './running-tools.js';

export interface Result {
  code: number;
  stdout: string;
  // Set when the command met a limit of the run, so the run ends as one that the watches end.
  limit?: true;
}

// The errors that ended a command are printed by the program, in one way for every command; calls counts the reviewer calls made before them.
export type Answer = Result | { errors: ErrorItem[]; calls?: number };

export interface CommandContext {
  cwd: string;
  json: boolean;
  tools: RunningTools;
  runtime: Runtime;
  version: () => string;
  // The path of a program that the PATH of the run leads to.
  programAt: (name: string) => string | null;
  // Takes a line for standard error while the command still runs.
  warn?: (line: string) => void;
}

export type Command = (args: Arguments, context: CommandContext) => Promise<Answer>;
