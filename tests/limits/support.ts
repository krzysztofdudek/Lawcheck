import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GIT_ENV } from '../acceptance/helpers.ts';
import { startTool } from '../harness/tool.ts';
import type { Expect, Run } from '../harness/tool.ts';
import * as NUMBERS from '../numbers.ts';

export const MiB = 1024 * 1024;

export interface RunOptions extends Expect {
  env?: NodeJS.ProcessEnv;
  node?: string[];
}

// Through the harness, so every run is checked whole; the time a run took is printed and never asserted, so a slow system shows as a number and not as a red.
export async function run(cwd: string, args: string[], options: RunOptions = {}): Promise<Run> {
  const result = await startTool(cwd, args, GIT_ENV, options).ended;
  if (options.budget !== undefined) process.stdout.write(`# ${args.join(' ')}: ${result.ms} ms of a budget of ${(NUMBERS as Record<string, unknown>)[options.budget]} ms\n`);
  return result;
}


// The bytes after the head are a hole: the file system stores nothing for them and reads them as zero bytes.
export function sparse(repo: string, path: string, head: string, size: number): void {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  const fd = openSync(full, 'w');
  try {
    if (head !== '') writeSync(fd, head);
    ftruncateSync(fd, size);
  } finally {
    closeSync(fd);
  }
}

// A head of 8,000 bytes without a NUL makes the file text, whatever follows.
export function textHead(firstLine: string): string {
  const line = 'export const a = 1;\n';
  let head = firstLine;
  while (head.length < 8000) head += line;
  return head;
}

// Megabytes that differ are told by their numbers; a comparison of the two texts would print them and show nothing.
export function assertSameText(actual: string, expected: string, what: string): void {
  if (actual === expected) return;
  let same = 0;
  while (same < actual.length && actual[same] === expected[same]) same++;
  assert.fail(`${what} holds ${actual.length} of ${expected.length} characters and ${actual.split('\n').length - 1} of ${expected.split('\n').length - 1} lines, and is the expected text up to character ${same}`);
}

export function errorLines(stdout: string): string[] {
  return stdout.split('\n').filter((line) => /(^|  )error\[[a-z0-9-]+\]  /.test(line));
}

export const RAISE = 'ask the user to raise memory in .lawcheck/config.yaml (this machine allows N MiB)';
export const LARGER = 'run Lawcheck on a machine with more memory';

// What a machine allows is a number of its own.
export function onAnyMachine(text: string): string {
  return text.replace(/\(this machine allows \d+ MiB\)/, '(this machine allows N MiB)');
}
