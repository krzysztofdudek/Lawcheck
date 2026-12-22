export interface StepRecordDoor {
  step(what: string, file?: string): void;
}

export interface MachineDoor {
  platform: NodeJS.Platform;
  now(): number;
  sleep(ms: number): Promise<void>;
}
