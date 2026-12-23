import type { Hide } from '../../core/review/masking.js';
import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { ownKey } from './env.js';
import type { Env } from '../processes/find-program.js';
import { chatCompletion } from './openai-compatible.js';

const OWN_ENDPOINT = 'https://api.openai.com/v1';

export function openai(config: ReviewerConfig, env: Env, hide: Hide): Provider {
  const owned = ownKey(env, 'openai', OWN_ENDPOINT, 'OPENAI_API_KEY');
  const { problem, keyed } = owned;
  return {
    keys: owned.key === null ? [] : [owned.key],
    ready: () => problem,
    fix: () => owned.fix,
    async ask(prompt, seconds) {
      if (keyed === null) return { failure: String(owned.problem), resend: false, fix: owned.fix };
      const { base, fromVariable, keyName } = owned;
      return chatCompletion(keyed, config, prompt, { hide, base, fromVariable, keyName, seconds });
    },
  };
}
