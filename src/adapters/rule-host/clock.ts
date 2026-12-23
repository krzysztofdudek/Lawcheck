import type { RulesTime } from '../../core/doors/rules.js';
import { RULES_RUN_MS } from '../../core/report/limits.js';

// One clock for the script rules of a run. It stands still while no rule runs, such as between two portions.
export function rulesTime(): RulesTime {
  const controller = new AbortController();
  let left = RULES_RUN_MS;
  return {
    signal: controller.signal,
    async during(work) {
      const since = Date.now();
      const timer = setTimeout(() => controller.abort(), left);
      try {
        return await work();
      } finally {
        clearTimeout(timer);
        left = Math.max(left - (Date.now() - since), 0);
      }
    },
  };
}

// The tool reads what a rule asks for in its own thread, where it cannot take another rule's ask, and so cannot stop that rule's clock, until the read ends; the time any read takes therefore counts toward no call.
export class ReadClock {
  private reads = 0;
  private since = 0;
  private ended = 0;

  total(): number {
    return this.ended + (this.reads > 0 ? Date.now() - this.since : 0);
  }

  async during<T>(work: () => Promise<T>): Promise<T> {
    if (this.reads++ === 0) this.since = Date.now();
    try {
      return await work();
    } finally {
      if (--this.reads === 0) this.ended += Date.now() - this.since;
    }
  }
}

export class CallClock {
  private timer: NodeJS.Timeout | undefined;
  private left = 0;
  private since = 0;
  private readAt = 0;

  constructor(
    private readonly limitMs: number,
    private readonly reads: ReadClock,
    private readonly passed: () => void,
  ) {}

  start(limitMs = this.limitMs): void {
    this.left = limitMs;
    this.goOn();
  }

  pause(): void {
    this.stop();
    this.left -= this.spent();
  }

  goOn(): void {
    this.since = Date.now();
    this.readAt = this.reads.total();
    this.timer = setTimeout(() => {
      const used = this.spent();
      if (used >= this.left) return this.passed();
      this.left -= used;
      this.goOn();
    }, Math.max(this.left, 0));
  }

  stop(): void {
    clearTimeout(this.timer);
  }

  private spent(): number {
    return Date.now() - this.since - (this.reads.total() - this.readAt);
  }
}
