import type { Hide } from '../../core/review/masking.js';
import type { Asked, Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { post } from './http.js';
import type { Call } from './http.js';
import { ENDPOINT_FIX, endpointOf, headerProblem, keyFix, variable } from './env.js';
import type { Env } from '../processes/find-program.js';

interface Server {
  url: string;
  key: string | null;
}

export async function chatCompletion({ url, key }: Server, config: ReviewerConfig, prompt: string, call: Omit<Call, 'timeoutSeconds'>): Promise<Asked> {
  const headers: Record<string, string> = key === null ? {} : { authorization: `Bearer ${key}` };
  const body = {
    model: config.model,
    messages: [{ role: 'user', content: prompt }],
    temperature: config.temperature,
    response_format: { type: 'json_object' },
  };
  const posted = await post({ url: `${url}/chat/completions`, headers, body }, { ...call, timeoutSeconds: config.timeout, from: config.from });
  if ('failure' in posted) return posted;
  const content = (posted.body as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content;
  return { answer: typeof content === 'string' ? content : '' };
}

export function openaiCompatible(config: ReviewerConfig, env: Env, hide: Hide): Provider {
  const endpoint = endpointOf(env);
  const key = variable(env, 'LAWCHECK_REVIEWER_KEY');
  const fix =
    endpoint === null
      ? 'set LAWCHECK_REVIEWER_ENDPOINT to the base address of the server, such as http://localhost:8000/v1'
      : 'problem' in endpoint
        ? ENDPOINT_FIX
        : keyFix('LAWCHECK_REVIEWER_KEY');
  const noAddress = 'openai-compatible needs the address of its endpoint in LAWCHECK_REVIEWER_ENDPOINT';
  return {
    keys: key === null ? [] : [key],
    ready() {
      if (endpoint === null) return noAddress;
      if ('problem' in endpoint) return endpoint.problem;
      return headerProblem('LAWCHECK_REVIEWER_KEY', key);
    },
    fix: () => fix,
    async ask(prompt, seconds) {
      if (endpoint === null) return { failure: noAddress, resend: false, fix };
      if ('problem' in endpoint) return { failure: endpoint.problem, resend: false, fix };
      const call = { hide, base: endpoint.url, fromVariable: true, keyName: 'LAWCHECK_REVIEWER_KEY', seconds };
      return chatCompletion({ url: endpoint.url, key }, config, prompt, call);
    },
  };
}
