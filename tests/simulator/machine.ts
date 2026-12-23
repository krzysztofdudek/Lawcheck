import { turn } from '../harness/time.ts';
import type { MachineDoor } from '../../dist/core/doors/machine.js';

// The machine door with a held clock: a wait moves the clock by what was asked for and ends at the next turn.
export function heldClock(real: MachineDoor): MachineDoor {
  let ahead = 0;
  return {
    platform: real.platform,
    now: () => real.now() + ahead,
    sleep: (ms) =>
      new Promise((done) => {
        ahead += Math.max(ms, 0);
        void turn().then(done);
      }),
  };
}
