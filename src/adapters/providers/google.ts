import type { Hide } from '../../core/review/masking.js';
import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { post } from './http.js';
import { ownKey } from './env.js';
import type { Env } from '../processes/find-program.js';

const OWN_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta';

function hasText(part: { text?: unknown; thought?: unknown } | null): part is { text: string; thought?: unknown } {
  return typeof part === 'object' && part !== null && typeof part.text === 'string';
}

export function google(config: ReviewerConfig, env: Env, hide: Hide): Provider {
  const owned = ownKey(env, 'google', OWN_ENDPOINT, 'GOOGLE_API_KEY');
  const { problem, keyed } = owned;
  return {
    keys: owned.key === null ? [] : [owned.key],
    ready: () => problem,
    fix: () => owned.fix,
    async ask(prompt, seconds) {
      if (keyed === null) return { failure: String(owned.problem), resend: false, fix: owned.fix };
      const body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: config.temperature, responseMimeType: 'application/json' },
      };
      const url = `${keyed.url}/models/${encodeURIComponent(config.model ?? '')}:generateContent`;
      const posted = await post(
        { url, headers: { 'x-goog-api-key': keyed.key }, body },
        {
          timeoutSeconds: config.timeout,
          from: config.from,
          hide, base: owned.base, fromVariable: owned.fromVariable, keyName: owned.keyName, seconds,
        },
      );
      if ('failure' in posted) return posted;
      const parts = (posted.body as { candidates?: { content?: { parts?: unknown } }[] } | null)?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) return { answer: '' };
      const texts = parts.filter((part) => hasText(part) && part.thought !== true).map((part) => part.text);
      return { answer: texts.join('') };
    },
  };
}
