import { hide } from './keys.js';
import { renderErrors } from './output/errors.js';
import type { ErrorItem } from './core/report/shapes.js';
import type { Runtime } from './environment.js';

export interface Result {
  code: number;
  stdout: string;
}

export function usageError(problem: string, json: boolean, command: string | null): Result {
  return errorResult([{ code: 'usage', file: null, line: null, message: problem }], json, command);
}

export function errorResult(errors: ErrorItem[], json: boolean, command: string | null, calls = 0): Result {
  return { code: 2, stdout: renderErrors(errors, { json, hide, command, calls }) };
}

export interface CheckContext {
  cwd: string;
  env: NodeJS.ProcessEnv;
  warn?: (line: string) => void;
  runtime?: Runtime;
}
