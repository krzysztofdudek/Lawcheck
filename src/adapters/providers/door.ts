import type { ProvidersDoor } from '../../core/doors/providers.js';
import type { Lifetime } from '../processes/lifetime.js';
import { createProvider } from './index.js';

export function providersDoor(lifetime: Lifetime): ProvidersDoor {
  return { createProvider: (config, env, hide) => createProvider(config, env, { hide, lifetime }) };
}
