import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

// A config past the tool's limit of 1 MiB is refused by Lawcheck itself; the hook reads none of it.
export const CONFIG_BYTES = 1024 * 1024;

export const RUNNERS = {
  global: { words: ['lawcheck'], install: 'npm i -g lawcheck' },
  npx: { words: ['npx', '--no-install', 'lawcheck'], install: 'npm install' },
  pnpm: { words: ['pnpm', 'exec', 'lawcheck'], install: 'pnpm install' },
  yarn: { words: ['yarn', 'run', 'lawcheck'], install: 'yarn install' },
  bun: { words: ['bun', 'x', '--no-install', 'lawcheck'], install: 'bun install' },
};

export function findRoot(start) {
  let dir = resolve(start);
  for (;;) {
    try {
      // A law.yaml that is a folder counts too, so that lawcheck prime can say what is wrong with it.
      statSync(join(dir, '.lawcheck', 'law.yaml'));
      return realpathSync(dir);
    } catch {
      // No law.yaml to be seen in this folder, so the search goes on in the folder above.
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function runnerValue(text) {
  for (const raw of text.replace(/^\uFEFF/, '').split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!line.startsWith('runner:')) continue;
    const rest = line.slice('runner:'.length);
    const comment = rest.search(/[ \t]#/);
    return (comment < 0 ? rest : rest.slice(0, comment)).replace(/^[ \t]+|[ \t]+$/g, '');
  }
  return 'global';
}

function configuredRunner(root) {
  try {
    const path = join(root, '.lawcheck', 'config.yaml');
    const stat = statSync(path);
    return stat.isFile() && stat.size <= CONFIG_BYTES ? runnerValue(readFileSync(path, 'utf8')) : 'global';
  } catch {
    // A config.yaml that is missing or cannot be read names no runner; lawcheck check says what is wrong with it.
    return 'global';
  }
}

export function runnerAt(root) {
  const value = configuredRunner(root);
  if (!Object.hasOwn(RUNNERS, value)) return { bad: value };
  const runner = RUNNERS[value];
  return { name: value, words: runner.words, install: runner.install, cmd: runner.words.join(' ') };
}
