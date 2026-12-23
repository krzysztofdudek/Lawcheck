import { join } from 'node:path';
import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { Env } from '../processes/find-program.js';
import { plainOutput } from './program-answer.js';
import { programProvider } from './program.js';
import type { OfRun } from './program.js';

export const POLICY_FILE = 'no-tools.toml';
export const NO_TOOLS_POLICY = '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n';
// An allow list that is present admits only the servers it names, and an empty name is refused at start.
export const NO_MCP_SERVER = 'lawcheck-allows-no-mcp-server';

export function geminiArguments(model: string | null, aside: string): string[] {
  return [
    '--output-format',
    'text',
    ...(model === null ? [] : ['--model', model]),
    '--skip-trust',
    '--approval-mode',
    'plan',
    '--extensions',
    'none',
    '--allowed-mcp-server-names',
    NO_MCP_SERVER,
    '--policy',
    join(aside, POLICY_FILE),
  ];
}

export function geminiCli(config: ReviewerConfig, env: Env, run: OfRun): Provider {
  return programProvider(
    {
      name: 'gemini',
      args: (aside) => geminiArguments(config.model, aside!),
      read: plainOutput('gemini', run.hide, config.from),
      aside: { [POLICY_FILE]: NO_TOOLS_POLICY },
    },
    { ...run, env, timeoutSeconds: config.timeout, from: config.from },
  );
}
