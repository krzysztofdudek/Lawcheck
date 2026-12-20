import type { Git } from '../../adapters/git/git.js';
import type { StepRecord } from '../../adapters/machine/step-record.js';
import type { Hide } from '../../core/review/masking.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';

// What a thread of the tool holds once and every step of a run takes from it.
export interface RunTools {
  git: Git;
  record: StepRecord;
  // The environment the run started with, which the settings and the keys come from.
  readonly env: Record<string, string | undefined>;
  hide: Hide;
  addKeys(keys: string[]): void;
  hideKeysOf(config: ReviewerConfig): void;
}
