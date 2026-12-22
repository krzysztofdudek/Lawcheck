import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { read, write } from './helpers.ts';

export function edit(s: string, from: string, to: string): void {
  const text = read(s, '.lawcheck/law.yaml');
  assert.ok(text.includes(from), `the sample law has no "${from}"`);
  write(s, '.lawcheck/law.yaml', text.replace(from, to));
}

export function noCopyLeft(s: string): void {
  const local = join(s, '.lawcheck/.local');
  assert.deepEqual(existsSync(local) ? readdirSync(local) : [], [], 'the copy of the rules is gone');
}
