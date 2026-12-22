import { setTimeout as sleep } from 'node:timers/promises';
import type { MachineDoor } from '../../core/doors/machine.js';

export function machineDoor(): MachineDoor {
  return {
    platform: process.platform,
    now: () => Date.now(),
    sleep: async (ms) => void (await sleep(ms)),
  };
}
