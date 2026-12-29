import type { Provider } from '../../core/review/provider.js';
import type { NameVariables, ReviewerConfig } from '../../core/settings/settings.js';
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
  const { variables } = config;
  if (variables === undefined) return providerFor(config, env, run);
  const provider = providerFor(config, viewOf(env, variables), run);
  return provider === null ? null : sayingNames(provider, variables);
}

// A provider reads the plain variables, so a reviewer with a name gets the ones that are its own under the plain names, and no other key.
function viewOf(env: Env, { endpoint, key }: NameVariables): Env {
  return { ...env, LAWCHECK_REVIEWER_ENDPOINT: env[endpoint], LAWCHECK_REVIEWER_KEY: key === null ? undefined : env[key] };
}

// The next steps of a provider name the plain variables, and this name takes others.
function sayingNames(provider: Provider, { endpoint, keyName }: NameVariables): Provider {
  const said = (text: string) => text.replace(/LAWCHECK_REVIEWER_ENDPOINT\b/g, endpoint).replace(/LAWCHECK_REVIEWER_KEY\b/g, keyName);
  const { probe } = provider;
  return {
    keys: provider.keys,
    ready: () => {
      const problem = provider.ready();
      return problem === null ? null : said(problem);
    },
    fix: () => said(provider.fix()),
    ...(probe === undefined
      ? {}
      : {
          probe: async () => {
            const found = await probe();
            return 'problem' in found ? { problem: said(found.problem), fix: said(found.fix) } : found;
          },
        }),
    ask: async (prompt, seconds) => {
      const asked = await provider.ask(prompt, seconds);
      return 'failure' in asked ? { ...asked, failure: said(asked.failure), fix: asked.fix === undefined ? asked.fix : said(asked.fix) } : asked;
    },
  };
}

function providerFor(config: ReviewerConfig, env: Env, run: OfRun): Provider | null {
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
