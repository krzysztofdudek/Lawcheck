import type { Hide } from '../../core/review/masking.js';
import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { get, post } from './http.js';
import { ENDPOINT_FIX, endpointOf } from './env.js';
import type { Env } from '../processes/find-program.js';

const OWN_ENDPOINT = 'http://localhost:11434';
const PROBE_SECONDS = 5;

export function ollama(config: ReviewerConfig, env: Env, hide: Hide): Provider {
  const endpoint = endpointOf(env);
  const base = endpoint !== null && 'url' in endpoint ? endpoint.url : OWN_ENDPOINT;
  return {
    keys: [],
    ready() {
      return endpoint !== null && 'problem' in endpoint ? endpoint.problem : null;
    },
    fix: () => ENDPOINT_FIX,
    async probe() {
      const got = await get(`${base}/api/version`, PROBE_SECONDS, base);
      if ('failure' in got) return { problem: got.failure, fix: got.fix };
      if (got.status !== 200) return { problem: `${base}/api/version answered HTTP ${got.status}, so no Ollama server is there`, fix: `set LAWCHECK_REVIEWER_ENDPOINT to the address of the Ollama server` };
      return { at: base };
    },
    async ask(prompt, seconds) {
      if (endpoint !== null && 'problem' in endpoint) return { failure: endpoint.problem, resend: false, fix: ENDPOINT_FIX };
      const body = {
        model: config.model,
        messages: [{ role: 'user', content: prompt }],
        stream: false,
        format: 'json',
        options: { temperature: config.temperature },
      };
      const posted = await post(
        { url: `${base}/api/chat`, headers: {}, body },
        {
          timeoutSeconds: config.timeout,
          from: config.from,
          hide, base, fromVariable: endpoint !== null, keyName: null, seconds,
        },
      );
      if ('failure' in posted) return posted;
      const content = (posted.body as { message?: { content?: unknown } } | null)?.message?.content;
      return { answer: typeof content === 'string' ? content : '' };
    },
  };
}
