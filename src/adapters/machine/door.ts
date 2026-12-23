import { setTimeout as sleep } from 'node:timers/promises';
import type { MachineDoor } from '../../core/doors/machine.js';
import { MiB } from '../../core/text/numbers.js';
import { memoryTotal, memoryRoom } from './capacity.js';

export function machineDoor(): MachineDoor {
  return {
    memory: (mebibytes) => {
      const total = memoryTotal();
      return { total, ...memoryRoom(mebibytes === null ? undefined : mebibytes * MiB, total) };
    },
    platform: process.platform,
    now: () => Date.now(),
    sleep: async (ms) => void (await sleep(ms)),
  };
}
