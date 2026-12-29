import { SIGNING_KEY } from '../../core/review/masking.js';
import type { Env } from '../processes/find-program.js';
import { variable } from './env.js';

export const LAWCHECK_VARIABLES = ['LAWCHECK_REVIEWER_ENDPOINT', 'LAWCHECK_REVIEWER_KEY', SIGNING_KEY];

// The address and the key of one reviewer of `reviewers`.
const NAMED_VARIABLE = /^LAWCHECK_REVIEWER_(ENDPOINT|KEY)_/;

// A sign-in variable that holds a command which prints a key, not a key.
const NOT_KEYS = ['COPILOT_PROVIDER_API_KEY_COMMAND'];

// The variables each program documents for its own sign-in; a program gets its own and no other's.
export const SIGN_IN_VARIABLES: Record<string, string[]> = {
  claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'],
  codex: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  copilot: [
    'COPILOT_GITHUB_TOKEN',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'COPILOT_PROVIDER_API_KEY',
    'COPILOT_PROVIDER_API_KEY_COMMAND',
    'COPILOT_PROVIDER_BEARER_TOKEN',
  ],
  agy: ['GEMINI_API_KEY'],
};

function hiddenFrom(program: string): string[] {
  const own = SIGN_IN_VARIABLES[program] ?? [];
  const others = Object.values(SIGN_IN_VARIABLES).flat().filter((name) => !own.includes(name));
  return [...LAWCHECK_VARIABLES, ...others];
}

export function programEnv(env: Env, program: string, platform: NodeJS.Platform = process.platform): Env {
  const hiddenNames = hiddenFrom(program);
  const isHidden = (key: string) => {
    const name = platform === 'win32' ? key.toUpperCase() : key;
    return hiddenNames.includes(name) || NAMED_VARIABLE.test(name);
  };
  return Object.fromEntries(Object.entries(env).filter(([key]) => !isHidden(key)));
}

export function signInKeys(env: Env, program: string): string[] {
  const names = (SIGN_IN_VARIABLES[program] ?? []).filter((name) => !NOT_KEYS.includes(name));
  return names.map((name) => variable(env, name)).filter((key) => key !== null);
}
