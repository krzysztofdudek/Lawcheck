import type { Provider } from '../core/review/provider.js';
import type { ReviewerConfig } from '../core/settings/settings.js';
import { post } from './http.js';
import { ownKey } from './env.js';
import type { Env } from './env.js';

const OWN_ENDPOINT = 'https://api.anthropic.com/v1';

export function anthropic(config: ReviewerConfig, env: Env): Provider {
  const owned = ownKey(env, 'anthropic', OWN_ENDPOINT, 'ANTHROPIC_API_KEY');
  const { problem, keyed } = owned;
  return {
    keys: owned.key === null ? [] : [owned.key],
    ready: () => problem,
    fix: () => owned.fix,
    async ask(prompt, seconds) {
      if (keyed === null) return { failure: 'anthropic has no valid endpoint and key', resend: false, fix: owned.fix };
      const headers = { 'x-api-key': keyed.key, 'anthropic-version': '2023-06-01' };
      const body = {
        model: config.model,
        max_tokens: 8192,
        temperature: config.temperature,
        messages: [{ role: 'user', content: prompt }],
      };
      const posted = await post(`${keyed.url}/messages`, headers, body, config.timeout, { base: owned.base, keyName: owned.keyName, seconds });
      if ('failure' in posted) return posted;
      const content = (posted.body as { content?: unknown } | null)?.content;
      if (!Array.isArray(content)) return { answer: '' };
      const texts = content
        .filter((item): item is { type: string; text: string } => typeof item === 'object' && item !== null && item.type === 'text' && typeof item.text === 'string')
        .map((item) => item.text);
      return { answer: texts.join('') };
    },
  };
}
