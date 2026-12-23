import type { Env } from '../processes/find-program.js';

export const ENDPOINT_FIX = 'set LAWCHECK_REVIEWER_ENDPOINT to an http: or https: address with no user, password, query or fragment';

export function keyFix(name: string): string {
  return `set ${name} to the key alone, with no space or line break`;
}

export function variable(env: Env, name: string): string | null {
  const value = env[name];
  return value === undefined || value === '' ? null : value;
}

export function headerProblem(name: string, value: string | null): string | null {
  return value !== null && /[^!-~]/.test(value) ? `${name} holds a character an HTTP header cannot carry` : null;
}

export function endpointOf(env: Env): { url: string } | { problem: string } | null {
  const value = variable(env, 'LAWCHECK_REVIEWER_ENDPOINT');
  if (value === null) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    // The parser's own words give an agent nothing to act on; the problem names the variable to fix.
    return { problem: 'LAWCHECK_REVIEWER_ENDPOINT is no URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { problem: 'LAWCHECK_REVIEWER_ENDPOINT is no http: or https: address' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { problem: 'LAWCHECK_REVIEWER_ENDPOINT holds a user or a password; the key goes in LAWCHECK_REVIEWER_KEY' };
  }
  if (parsed.search !== '' || parsed.hash !== '' || /[?#]/.test(value)) {
    return { problem: 'LAWCHECK_REVIEWER_ENDPOINT holds a query or a fragment; it takes the base address alone' };
  }
  return { url: value.replace(/\/+$/, '') };
}

export interface Keyed {
  url: string;
  key: string;
}

export interface Owned {
  key: string | null;
  problem: string | null;
  fix: string;
  keyName: string;
  base: string;
  fromVariable: boolean;
  keyed: Keyed | null;
}

export function ownKey(env: Env, provider: string, ownUrl: string, ownVariable: string): Owned {
  const endpoint = endpointOf(env);
  const base = endpoint !== null && 'url' in endpoint ? endpoint.url : ownUrl;
  const fromVariable = endpoint !== null;
  const keyName = endpoint === null && variable(env, ownVariable) !== null ? ownVariable : 'LAWCHECK_REVIEWER_KEY';
  if (endpoint !== null && 'problem' in endpoint) {
    return { key: variable(env, keyName), problem: endpoint.problem, fix: ENDPOINT_FIX, keyName, base, fromVariable, keyed: null };
  }
  const key = variable(env, keyName);
  if (key === null) {
    return endpoint === null
      ? { key: null, problem: `${provider} needs a key in ${ownVariable} or LAWCHECK_REVIEWER_KEY`, fix: `set ${ownVariable} to your ${provider} key`, keyName, base, fromVariable, keyed: null }
      : {
          key: null,
          problem: `with LAWCHECK_REVIEWER_ENDPOINT set, ${provider} sends LAWCHECK_REVIEWER_KEY alone, and it is not set`,
          fix: `set LAWCHECK_REVIEWER_KEY to the key for ${base}, or unset LAWCHECK_REVIEWER_ENDPOINT to call ${ownUrl} with ${ownVariable}`,
          keyName,
          base,
          fromVariable,
          keyed: null,
        };
  }
  const problem = headerProblem(keyName, key);
  return { key, problem, fix: keyFix(keyName), keyName, base, fromVariable, keyed: problem === null ? { url: base, key } : null };
}
