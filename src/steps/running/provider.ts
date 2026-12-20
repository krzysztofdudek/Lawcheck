import type { Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { RunTools } from '../opening/run-tools.js';

type KeyTools = Pick<RunTools, 'providers' | 'hide' | 'addKeys'>;

// The keys a provider would send or hand on are hidden from the moment it exists.
export function providerOf({ providers, hide, addKeys }: KeyTools, config: ReviewerConfig, env: RunTools['env']): Provider | null {
  const provider = providers.createProvider(config, env, hide);
  if (provider !== null) addKeys(provider.keys);
  return provider;
}
