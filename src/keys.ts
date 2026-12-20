import { hidden, hiddenInJson } from './core/review/masking.js';

// The environment key goes to whichever HTTP provider is configured, so it is hidden in every run; the configured provider adds the keys it would send or pass on once the config is read.
export const KEY_VARIABLES = ['LAWCHECK_REVIEWER_KEY'];

// The private key that signs the passes a review records, when the law names signers.
export const SIGNING_KEY = 'LAWCHECK_SIGNING_KEY';

let known: string[] = [];
let environment: Record<string, string | undefined> = {};

export function useKeys(env: Record<string, string | undefined>): void {
  environment = env;
  known = [...KEY_VARIABLES, SIGNING_KEY].map((name) => env[name] ?? '').filter((key) => key !== '');
}

export function keyEnvironment(): Record<string, string | undefined> {
  return environment;
}

export function addKeys(keys: string[]): void {
  known = [...new Set([...known, ...keys])];
}

export function knownKeys(): string[] {
  return known;
}

export function hide(text: string): string {
  return hidden(text, known);
}

export function hiddenJson(text: string): string {
  return hiddenInJson(text, known);
}
