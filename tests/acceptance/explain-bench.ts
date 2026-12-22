import assert from 'node:assert/strict';
import { lawcheck } from './helpers.ts';

export async function explain(cwd: string, ...args: string[]) {
  return lawcheck(cwd, ['explain', ...args]);
}

export async function same(cwd: string, args: string[], expected: string): Promise<void> {
  const result = await explain(cwd, ...args);
  assert.equal(result.stdout, expected, args.join(' '));
  assert.equal(result.code, 0, args.join(' '));
}
