import type { Hide } from '../../core/review/masking.js';
import type { Asked, Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { Env } from '../processes/find-program.js';
import { programFailure } from './program-answer.js';
import type { Ended } from './program-answer.js';
import { programProvider } from './program.js';
import type { OfRun } from './program.js';

export function claudeArguments(model: string | null): string[] {
  return [
    '--print',
    '--output-format',
    'json',
    ...(model === null ? [] : ['--model', model]),
    '--tools',
    '',
    '--disable-slash-commands',
    '--setting-sources',
    '',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--no-session-persistence',
  ];
}

export function readOutput(ended: Ended, hide: Hide, from?: ReviewerConfig['from']): Asked {
  const { code, stdout } = ended;
  let envelope: Record<string, unknown> | null = null;
  try {
    const value: unknown = JSON.parse(stdout.trim());
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) envelope = value as Record<string, unknown>;
  } catch {
    // Output that is no JSON is no envelope, and the failure below names what was printed.
    envelope = null;
  }
  const result = envelope !== null && typeof envelope.result === 'string' ? envelope.result : null;
  if (code !== 0 || envelope?.is_error === true) return programFailure('claude', ended, hide, { first: result, from });
  return { answer: envelope?.type === 'result' && result !== null ? result : stdout };
}

export function claudeCode(config: ReviewerConfig, env: Env, run: OfRun): Provider {
  return programProvider(
    {
      name: 'claude',
      args: () => claudeArguments(config.model),
      read: (ended) => readOutput(ended, run.hide, config.from),
    },
    { ...run, env, timeoutSeconds: config.timeout, from: config.from },
  );
}
