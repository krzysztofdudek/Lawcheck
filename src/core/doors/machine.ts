import type { MemoryRoom } from '../report/next-steps.js';

export interface StepRecordDoor {
  step(what: string, file?: string): void;
  // The setting memory, in MiB, or null for the default.
  mayHold(mebibytes: number | null): void;
}

// In bytes: what the machine or the container has, the most a run may hold on it, and what a run may hold with this setting.
export interface MachineMemory extends MemoryRoom {
  total: number;
}

export interface MachineDoor {
  memory(mebibytes: number | null): MachineMemory;
  platform: NodeJS.Platform;
  now(): number;
  sleep(ms: number): Promise<void>;
}
