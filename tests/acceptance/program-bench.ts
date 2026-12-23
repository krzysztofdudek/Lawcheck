import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plural } from '../../dist/core/text/numbers.js';
import { whyOf, writeFakeProgram } from './fake-reviewer.ts';
import { pathWith, write } from './helpers.ts';
import { fakeWrites } from '../harness/tool.ts';

// The sign-in variables of each program that hold a key (docs/config.md, Variables); copilot's COPILOT_PROVIDER_API_KEY_COMMAND holds a command.
export const SIGN_IN_KEYS: Record<string, string[]> = {
  codex: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  copilot: ['COPILOT_GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_PROVIDER_API_KEY', 'COPILOT_PROVIDER_BEARER_TOKEN'],
};
export const POLICY = '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n';
export const AGAIN = 'then run the same command again; what was answered is kept, so it asks only the rest';
export const PASSED = 'lawcheck: PASS  1 changed file (against main), 1 waiver, 1 reviewer call\nnote: this change adds 1 waiver: clear-errors at src/core/refund.ts:3\n';

export interface Program {
  provider: 'codex' | 'gemini-cli' | 'copilot-cli';
  name: 'codex' | 'gemini' | 'copilot';
  args: (model: string | null, recorded: string[], servers?: string[]) => string[];
  exits: number[];
  lists: boolean;
}

const CODEX_OFF = ['--disable', 'shell_tool', '--disable', 'view_image', '--disable', 'multi_agent', '--disable', 'goals', '--disable', 'hooks', '--disable', 'plugins', '--disable', 'apps', '-c', 'web_search=disabled'];

export const PROGRAMS: Program[] = [
  {
    provider: 'codex',
    name: 'codex',
    args: (model, _recorded, servers = []) => [
      'exec',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--ephemeral',
      '--ignore-rules',
      '--color',
      'never',
      ...CODEX_OFF,
      ...servers.flatMap((name) => ['-c', `mcp_servers.${name}.enabled=false`]),
      ...(model === null ? [] : ['--model', model]),
      '-',
    ],
    exits: [1],
    lists: true,
  },
  {
    provider: 'gemini-cli',
    name: 'gemini',
    args: (model, recorded) => [
      '--output-format',
      'text',
      ...(model === null ? [] : ['--model', model]),
      '--skip-trust',
      '--approval-mode',
      'plan',
      '--extensions',
      'none',
      '--allowed-mcp-server-names',
      'lawcheck-allows-no-mcp-server',
      '--policy',
      recorded[recorded.indexOf('--policy') + 1]!,
    ],
    exits: [1, 42, 53],
    lists: false,
  },
  {
    provider: 'copilot-cli',
    name: 'copilot',
    args: (model, _recorded, servers = []) => [
      '--silent',
      '--no-ask-user',
      '--no-custom-instructions',
      '--disable-builtin-mcps',
      ...servers.flatMap((name) => ['--disable-mcp-server', name]),
      '--available-tools=lawcheck-offers-no-tool',
      '--disallow-temp-dir',
      '--no-auto-update',
      ...(model === null ? [] : ['--model', model]),
    ],
    exits: [1],
    lists: true,
  },
];

export const configOf = (provider: string, extra = '') => ({
  onMain: (r: string) => write(r, '.lawcheck/config.yaml', `reviewer:\n  provider: ${provider}\n${extra}`),
});

export const after = (text: string, calls: number) => text.replace('ERROR  1 error\n', `ERROR  1 error, ${plural(calls, 'reviewer call')}\n`);

export function stopped(error: string, code: 'reviewer-unreachable' | 'reviewer-bad-answer', next: string): string {
  return `lawcheck: ERROR  1 error\n\n${error}\n  why:  ${whyOf(code)}\n\nnext: ${next}\n`;
}

export const UNREACHABLE = (message: string) => `src/core/refund.ts  error[reviewer-unreachable]  clear-errors: ${message}`;

export function fakeEnv(program: Program, dir: string, mode: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const bin = writeFakeProgram(join(dir, 'bin'), program.name);
  const upper = program.name.toUpperCase();
  fakeWrites(dir, ['record.json', 'record.json.part', 'asked.txt', 'listed.txt']);
  return {
    PATH: pathWith(bin),
    [`FAKE_${upper}_MODE`]: mode,
    [`FAKE_${upper}_RECORD`]: join(dir, 'record.json'),
    [`FAKE_${upper}_ASKED`]: join(dir, 'asked.txt'),
    [`FAKE_${upper}_LISTED`]: join(dir, 'listed.txt'),
    ...extra,
  };
}

export function record(dir: string) {
  return JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')) as { args: string[]; cwd: string; listing: string[]; stdin: string; pid: number; child?: number; policy: string | null; env: Record<string, string>; at: number };
}


export function named(program: Program, what: string, body: () => Promise<void>): Promise<void> {
  return body().catch((error: Error) => {
    error.message = `${program.provider}, ${what}: ${error.message}`;
    throw error;
  });
}

export function binaryOf(dir: string, program: Program): string {
  return join(dir, 'bin', program.name + (process.platform === 'win32' ? '.cmd' : ''));
}
