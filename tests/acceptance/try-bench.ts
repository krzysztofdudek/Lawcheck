import { lawcheck } from './helpers.ts';

export const tryIn = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) => lawcheck(cwd, ['try', ...args], env);
