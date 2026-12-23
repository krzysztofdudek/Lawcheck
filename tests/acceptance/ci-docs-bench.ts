import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { example } from '../harness/examples.ts';
import { CLI, git, newRepository, write } from './helpers.ts';

export interface Step {
  uses?: string;
  with?: Record<string, unknown>;
  run?: string;
  env?: Record<string, string>;
}

export const page = readFileSync(new URL('../../docs/ci.md', import.meta.url), 'utf8');

export const workflow = parse(example('ci-workflow')) as { on: Record<string, { branches?: string[] } | null>; permissions: Record<string, string>; jobs: { check: { steps: Step[] } } };

export const steps = workflow.jobs.check.steps;

export const runs = steps.flatMap((step) => (step.run === undefined ? [] : [step.run]));

export const REVIEWED_LAW = 'lawcheck: 0.1.0\n\nrules:\n  clear-errors:\n    why: An error says what to do next.\n\ntypes:\n  library:\n    paths: ["src/core/**"]\n    rules: [clear-errors]\n';

export const REVIEWER_RULE = 'Every error message says what happened and what to do next.\n';

export const OPENAI_CONFIG = 'reviewer:\n  provider: openai-compatible\n  model: test-model\n';

export const ANNOTATED_LAW = `lawcheck: 0.1.0

rules:
  no-console:
    why: Only the command layer writes to the terminal.
  no-todo:
    why: A TODO without an issue number gets forgotten.
    status: advisory

types:
  library:
    paths: ["src/core/**"]
    rules: [no-console, no-todo]
`;

export function sections(text = page): string[] {
  return text.split('\n').filter((line) => line.startsWith('#'));
}

// A stand-in for the dev dependency, so npx --no-install starts the built tool with no network.
export function standIn(clone: string): void {
  write(clone, 'node_modules/lawcheck/package.json', JSON.stringify({ name: 'lawcheck', version: '0.0.0', bin: { lawcheck: 'cli.js' } }));
  write(clone, 'node_modules/.bin/lawcheck', `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`);
  chmodSync(join(clone, 'node_modules/.bin/lawcheck'), 0o755);
  if (process.platform === 'win32') write(clone, 'node_modules/.bin/lawcheck.cmd', `@"${process.execPath}" "${CLI}" %*\r\n`);
}

// Stands in for npx --no-install and loads no npm. It gives the folder to put first on the PATH.
export function quickNpx(dir: string): string {
  write(dir, 'bin/npx', '#!/bin/sh\n[ "$1" = --no-install ] || exit 64\nprogram=$2\nshift 2\nexec "node_modules/.bin/$program" "$@"\n');
  chmodSync(join(dir, 'bin/npx'), 0o755);
  return join(dir, 'bin');
}

export function clone(dir: string, files: Record<string, string>): string {
  const origin = newRepository(join(dir, 'origin'), files);
  const work = join(dir, 'job');
  git(dir, 'clone', '-q', origin, work);
  git(work, 'remote', 'set-head', 'origin', '-d');
  git(work, 'checkout', '-q', '-b', 'work');
  return work;
}
