import { distance } from '../text/near.js';

export const RUNNERS = ['global', 'npx', 'pnpm', 'yarn', 'bun'] as const;
export type Runner = (typeof RUNNERS)[number];

export const RUNNER_COMMANDS: Record<Runner, { words: string[]; install: string }> = {
  global: { words: ['lawcheck'], install: 'npm i -g lawcheck' },
  npx: { words: ['npx', '--no-install', 'lawcheck'], install: 'npm install' },
  pnpm: { words: ['pnpm', 'exec', 'lawcheck'], install: 'pnpm install' },
  yarn: { words: ['yarn', 'run', 'lawcheck'], install: 'yarn install' },
  bun: { words: ['bun', 'x', '--no-install', 'lawcheck'], install: 'bun install' },
};

export function runnerLine(text: string): { value: string; line: number } | null {
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\r$/, '');
    if (!line.startsWith('runner:')) continue;
    const rest = line.slice('runner:'.length);
    const comment = rest.search(/[ \t]#/);
    return { value: (comment < 0 ? rest : rest.slice(0, comment)).replace(/^[ \t]+|[ \t]+$/g, ''), line: i + 1 };
  }
  return null;
}

export function runnerOf(text: string): string {
  return runnerLine(text)?.value ?? 'global';
}

export function unknownRunner(value: string): string {
  const scored = RUNNERS.map((name) => ({ name, d: distance(value, name) })).filter(({ d }) => d <= 2);
  const best = Math.min(...scored.map(({ d }) => d));
  const near = scored.filter(({ d }) => d === best).map(({ name }) => `'${name}'`);
  const part = near.length === 0 ? '' : ` (did you mean ${near.slice(0, 2).join(' or ')}?)`;
  return `the runner '${value}' is unknown${part}; it takes ${RUNNERS.join(', ').replace(/, (?=[^,]*$)/, ' or ')}`;
}

export const RUNNER_ONE_LINE = 'write runner on one line of its own at the top level, as runner: pnpm';

export function isRunner(name: string): name is Runner {
  return Object.hasOwn(RUNNER_COMMANDS, name);
}
