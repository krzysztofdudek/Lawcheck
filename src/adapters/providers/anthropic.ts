import type { Hide } from '../../core/review/masking.js';
import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { post } from './http.js';
import { ownKey } from './env.js';
import type { Env } from '../processes/find-program.js';

const OWN_ENDPOINT = 'https://api.anthropic.com/v1';

function isTextItem(item: { type?: unknown; text?: unknown } | null): item is { type: 'text'; text: string } {
  return typeof item === 'object' && item !== null && item.type === 'text' && typeof item.text === 'string';
}

export function anthropic(config: ReviewerConfig, env: Env, hide: Hide): Provider {
  const owned = ownKey(env, 'anthropic', OWN_ENDPOINT, 'ANTHROPIC_API_KEY');
  const { problem, keyed } = owned;
  return {
    keys: owned.key === null ? [] : [owned.key],
    ready: () => problem,
    fix: () => owned.fix,
    async ask(prompt, seconds) {
      if (keyed === null) return { failure: String(owned.problem), resend: false, fix: owned.fix };
      const headers = { 'x-api-key': keyed.key, 'anthropic-version': '2023-06-01' };
      const body = {
        model: config.model,
        max_tokens: 8192,
        temperature: config.temperature,
        messages: [{ role: 'user', content: prompt }],
      };
      const posted = await post(
        { url: `${keyed.url}/messages`, headers, body },
        {
          timeoutSeconds: config.timeout,
          from: config.from,
          hide, base: owned.base, fromVariable: owned.fromVariable, keyName: owned.keyName, seconds,
        },
      );
      if ('failure' in posted) return posted;
      const content = (posted.body as { content?: unknown } | null)?.content;
      if (!Array.isArray(content)) return { answer: '' };
      const texts = content.filter(isTextItem).map((item) => item.text);
      return { answer: texts.join('') };
    },
  };
}
