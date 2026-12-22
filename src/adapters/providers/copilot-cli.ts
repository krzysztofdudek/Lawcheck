import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { findProgram, variableOf } from '../processes/find-program.js';
import type { Env } from '../processes/find-program.js';
import { plainOutput } from './program-answer.js';
import { programProvider } from './program.js';
import type { OfRun, Prepared } from './program.js';

// The VS Code Copilot extension puts a program named copilot on PATH that only asks, interactively, to install the CLI.
const EXTENSION_STUB = /github\.copilot-chat[\\/]copilotCli/i;
// --available-tools offers only the tools it names; a name no tool has leaves the model none, while an empty value is ignored.
export const NO_TOOL = 'lawcheck-offers-no-tool';

export function copilotArguments(model: string | null, servers: string[] = []): string[] {
  return [
    '--silent',
    '--no-ask-user',
    '--no-custom-instructions',
    '--disable-builtin-mcps',
    ...servers.flatMap((name) => ['--disable-mcp-server', name]),
    `--available-tools=${NO_TOOL}`,
    '--disallow-temp-dir',
    '--no-auto-update',
    ...(model === null ? [] : ['--model', model]),
  ];
}

export function copilotServers(listed: string): Prepared {
  const fix = 'run copilot mcp list --json and fix what it says';
  let value: unknown;
  try {
    value = JSON.parse(listed);
  } catch {
    // The parser's own words give an agent nothing to act on; the failure names the command to run.
    return { failure: 'copilot mcp list --json printed no JSON', resend: false, fix };
  }
  const servers = (value as { mcpServers?: unknown } | null)?.mcpServers;
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers)) return { failure: 'copilot mcp list --json printed no mcpServers', resend: false, fix };
  const enabled = Object.entries(servers as Record<string, { enabled?: unknown }>).filter(([, server]) => server?.enabled !== false);
  return { args: enabled.map(([name]) => name) };
}

export function findCopilot(env: Env, platform: NodeJS.Platform = process.platform): string | null {
  const separator = platform === 'win32' ? ';' : ':';
  const path = (variableOf(env, 'PATH', platform) ?? '')
    .split(separator)
    .filter((dir) => !EXTENSION_STUB.test(dir))
    .join(separator);
  const key = platform === 'win32' ? (Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH') : 'PATH';
  return findProgram('copilot', { ...env, [key]: path }, platform);
}

export function copilotCli(config: ReviewerConfig, env: Env, run: OfRun): Provider {
  return programProvider(
    {
      name: 'copilot',
      args: (_aside, servers) => copilotArguments(config.model, servers),
      read: plainOutput('copilot', run.hide, config.from),
      find: (e) => findCopilot(e),
      prepare: async (list) => {
        const listed = await list(['mcp', 'list', '--json']);
        if ('failure' in listed) return { failure: `copilot could not list its MCP servers: ${listed.failure}`, resend: false, fix: listed.fix };
        return copilotServers(listed.answer);
      },
    },
    { ...run, env, timeoutSeconds: config.timeout, from: config.from },
  );
}
