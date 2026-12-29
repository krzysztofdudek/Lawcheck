import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { Env } from '../processes/find-program.js';
import { anthropic } from './anthropic.js';
import { antigravityCli } from './antigravity-cli.js';
import { claudeCode } from './claude-code.js';
import { codex } from './codex.js';
import { copilotCli } from './copilot-cli.js';
import { geminiCli } from './gemini-cli.js';
import { google } from './google.js';
import { ollama } from './ollama.js';
import { openai } from './openai.js';
import { openaiCompatible } from './openai-compatible.js';
import type { OfRun } from './program.js';

export function createProvider(config: ReviewerConfig, env: Env, run: OfRun): Provider | null {
  switch (config.provider) {
    case 'openai-compatible':
      return openaiCompatible(config, env, run.hide);
    case 'anthropic':
      return anthropic(config, env, run.hide);
    case 'openai':
      return openai(config, env, run.hide);
    case 'google':
      return google(config, env, run.hide);
    case 'ollama':
      return ollama(config, env, run.hide);
    case 'claude-code':
      return claudeCode(config, env, run);
    case 'codex':
      return codex(config, env, run);
    case 'gemini-cli':
      return geminiCli(config, env, run);
    case 'copilot-cli':
      return copilotCli(config, env, run);
    case 'antigravity-cli':
      return antigravityCli(config, env, run);
    default:
      return null;
  }
}
