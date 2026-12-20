import type { Provider } from '../core/review/provider.js';
import type { ReviewerConfig } from '../core/settings/settings.js';
import { anthropic } from './anthropic.js';
import { claudeCode } from './claude-code.js';
import { codex } from './codex.js';
import { copilotCli } from './copilot-cli.js';
import { geminiCli } from './gemini-cli.js';
import { google } from './google.js';
import { ollama } from './ollama.js';
import { openai } from './openai.js';
import { openaiCompatible } from './openai-compatible.js';
import { addKeys } from '../keys.js';
import type { Env } from './env.js';

export { hidden, KEY_SHOWN } from '../core/review/masking.js';

function created(config: ReviewerConfig, env: Env): Provider | null {
  switch (config.provider) {
    case 'openai-compatible':
      return openaiCompatible(config, env);
    case 'anthropic':
      return anthropic(config, env);
    case 'openai':
      return openai(config, env);
    case 'google':
      return google(config, env);
    case 'ollama':
      return ollama(config, env);
    case 'claude-code':
      return claudeCode(config, env);
    case 'codex':
      return codex(config, env);
    case 'gemini-cli':
      return geminiCli(config, env);
    case 'copilot-cli':
      return copilotCli(config, env);
    default:
      return null;
  }
}

export function createProvider(config: ReviewerConfig, env: Env): Provider | null {
  const provider = created(config, env);
  if (provider !== null) addKeys(provider.keys);
  return provider;
}
