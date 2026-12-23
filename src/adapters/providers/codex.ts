import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { Env } from '../processes/find-program.js';
import { plainOutput } from './program-answer.js';
import { programProvider } from './program.js';
import type { OfRun, Prepared } from './program.js';

// codex reads the key of -c as a path split at every dot, quotes included, so only such names can be switched off one by one.
const SERVER_NAME = /^[A-Za-z0-9_-]+$/;

export function codexArguments(model: string | null, servers: string[] = []): string[] {
  return [
    'exec',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--ephemeral',
    '--ignore-rules',
    '--color',
    'never',
    '--disable',
    'shell_tool',
    '--disable',
    'view_image',
    '--disable',
    'multi_agent',
    '--disable',
    'goals',
    '--disable',
    'hooks',
    '--disable',
    'plugins',
    '--disable',
    'apps',
    '-c',
    'web_search=disabled',
    ...servers.flatMap((name) => ['-c', `mcp_servers.${name}.enabled=false`]),
    ...(model === null ? [] : ['--model', model]),
    '-',
  ];
}

export function codexServers(listed: string): Prepared {
  const fix = 'run codex mcp list --json and fix what it says';
  let value: unknown;
  try {
    value = JSON.parse(listed);
  } catch {
    // The parser's own words give an agent nothing to act on; the failure names the command to run.
    return { failure: 'codex mcp list --json printed no JSON', resend: false, fix };
  }
  if (!Array.isArray(value)) return { failure: 'codex mcp list --json printed no list', resend: false, fix };
  const names: string[] = [];
  for (const server of value as { name?: unknown; enabled?: unknown }[]) {
    if (typeof server?.name !== 'string') return { failure: 'codex mcp list --json printed a server without a name', resend: false, fix };
    if (server.enabled === false) continue;
    if (!SERVER_NAME.test(server.name)) {
      return {
        failure: `codex would start the MCP server ${JSON.stringify(server.name)}, and a server whose name holds another character than a letter, a digit, _ or - cannot be switched off for one call`,
        resend: false,
        fix: `rename the server in ~/.codex/config.toml, or set enabled = false under [mcp_servers."${server.name}"]`,
      };
    }
    names.push(server.name);
  }
  return { args: names };
}

export function codex(config: ReviewerConfig, env: Env, run: OfRun): Provider {
  return programProvider(
    {
      name: 'codex',
      args: (_aside, servers) => codexArguments(config.model, servers),
      read: plainOutput('codex', run.hide, config.from),
      prepare: async (list) => {
        // Without the plugins, as in the call itself: codex refuses the call when it switches off a server that only a plugin brings.
        const listed = await list(['mcp', 'list', '--json', '--disable', 'plugins']);
        if ('failure' in listed) return { failure: `codex could not list its MCP servers: ${listed.failure}`, resend: false, fix: listed.fix };
        return codexServers(listed.answer);
      },
    },
    { ...run, env, timeoutSeconds: config.timeout, from: config.from },
  );
}
