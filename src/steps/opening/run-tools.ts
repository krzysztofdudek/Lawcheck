import type { DiskDoor } from '../../core/doors/disk.js';
import type { GitDoor } from '../../core/doors/git.js';
import type { MachineDoor, StepRecordDoor } from '../../core/doors/machine.js';
import type { OwnFilesDoor } from '../../core/doors/own-files.js';
import type { ProvidersDoor } from '../../core/doors/providers.js';
import type { ReadersDoor } from '../../core/doors/readers.js';
import type { VerdictsDoor } from '../../core/doors/verdicts.js';
import type { Hide } from '../../core/review/masking.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';

// What a thread of the tool holds once and every step of a run takes from it: each door to the outside, so no step reaches the outside by itself.
export interface RunTools {
  git: GitDoor;
  disk: DiskDoor;
  record: StepRecordDoor;
  machine: MachineDoor;
  readers: ReadersDoor;
  verdicts: VerdictsDoor;
  providers: ProvidersDoor;
  ownFiles: OwnFilesDoor;
  // The environment the run started with, which the settings and the keys come from.
  readonly env: Record<string, string | undefined>;
  hide: Hide;
  addKeys(keys: string[]): void;
  hideKeysOf(config: ReviewerConfig): void;
}
