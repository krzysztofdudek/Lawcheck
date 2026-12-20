import type { Provider } from '../core/review/provider.js';
import type { ReviewerConfig } from '../core/settings/settings.js';
import { ownKey } from './env.js';
import type { Env } from './env.js';
import { chatCompletion } from './openai-compatible.js';

const OWN_ENDPOINT = 'https://api.openai.com/v1';

export function openai(config: ReviewerConfig, env: Env): Provider {
  const owned = ownKey(env, 'openai', OWN_ENDPOINT, 'OPENAI_API_KEY');
  const { problem, keyed } = owned;
  return {
    keys: owned.key === null ? [] : [owned.key],
    ready: () => problem,
    fix: () => owned.fix,
    async ask(prompt, seconds) {
      if (keyed === null) return { failure: 'openai has no valid endpoint and key', resend: false, fix: owned.fix };
      return chatCompletion(keyed.url, keyed.key, config, prompt, { base: owned.base, keyName: owned.keyName, seconds });
    },
  };
}
