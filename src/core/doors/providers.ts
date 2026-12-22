import type { Hide } from '../review/masking.js';
import type { Provider } from '../review/provider.js';
import type { ReviewerConfig } from '../settings/settings.js';

export interface ProvidersDoor {
  createProvider(config: ReviewerConfig, env: Record<string, string | undefined>, hide: Hide): Provider | null;
}
