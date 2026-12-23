import { turn } from '../harness/time.ts';
import type { MachineDoor } from '../../dist/core/doors/machine.js';

// The machine door with a held clock: a wait moves the clock to its end at one of the next turns. Waits side by side end in the order of their ends and share the time, as on the real clock.
export function heldClock(real: MachineDoor): MachineDoor {
  let ahead = 0;
  const waiting: { until: number; done: () => void }[] = [];
  const endFirst = () => {
    const first = waiting.sort((a, b) => a.until - b.until).shift()!;
    ahead = Math.max(ahead, first.until);
    first.done();
  };
  return {
    memory: (mebibytes) => real.memory(mebibytes),
    platform: real.platform,
    now: () => real.now() + ahead,
    sleep: (ms) =>
      new Promise((done) => {
        waiting.push({ until: ahead + Math.max(ms, 0), done });
        void turn().then(endFirst);
      }),
  };
}
