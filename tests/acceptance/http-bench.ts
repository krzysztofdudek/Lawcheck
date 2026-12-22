import { plural } from '../../dist/core/text/numbers.js';
import { google, ollama, openai, whyOf } from './fake-reviewer.ts';
import type { Fake, Reply } from './fake-reviewer.ts';
import { write } from './helpers.ts';

export const UNREACHABLE = 'src/core/refund.ts  error[reviewer-unreachable]  ';

export const AGAIN = 'then run the same command again; what was answered is kept, so it asks only the rest';

export function stopped(error: string, code: 'reviewer-unreachable' | 'reviewer-bad-answer', next: string): string {
  return `lawcheck: ERROR  1 error\n\n${error}\n  why:  ${whyOf(code)}\n\nnext: ${next}\n`;
}

export const after = (text: string, calls: number) => text.replace('ERROR  1 error\n', `ERROR  1 error, ${plural(calls, 'reviewer call')}\n`);

export const failedWith = (message: string, fix: string) => stopped(`${UNREACHABLE}clear-errors: ${message}`, 'reviewer-unreachable', `${fix}, ${AGAIN}`);

export interface Http {
  provider: 'openai' | 'google' | 'ollama';
  path: string;
  env: (fake: Fake) => NodeJS.ProcessEnv;
  reply: (answer: string) => Reply;
  empty: string;
  error: string;
}

export const HTTP: Http[] = [
  {
    provider: 'openai',
    path: '/v1/chat/completions',
    env: (fake) => ({ LAWCHECK_REVIEWER_ENDPOINT: fake.url, LAWCHECK_REVIEWER_KEY: 'k1' }),
    reply: openai,
    empty: '{"choices":[]}',
    error: '{"error":{"message":"bad key","type":"invalid_request_error","code":"invalid_api_key"}}',
  },
  {
    provider: 'google',
    path: '/v1/models/test-model:generateContent',
    env: (fake) => ({ LAWCHECK_REVIEWER_ENDPOINT: fake.url, LAWCHECK_REVIEWER_KEY: 'k1' }),
    reply: (answer) => google(answer),
    empty: '{"candidates":[]}',
    error: '{"error":{"code":401,"message":"bad key","status":"UNAUTHENTICATED"}}',
  },
  {
    provider: 'ollama',
    path: '/api/chat',
    env: (fake) => ({ LAWCHECK_REVIEWER_ENDPOINT: fake.base }),
    reply: ollama,
    empty: '{"done":true}',
    error: '{"error":"bad key"}',
  },
];

export const configOf = (provider: string, extra = '') => ({
  onMain: (r: string) => write(r, '.lawcheck/config.yaml', `reviewer:\n  provider: ${provider}\n  model: test-model\n${extra}`),
});
