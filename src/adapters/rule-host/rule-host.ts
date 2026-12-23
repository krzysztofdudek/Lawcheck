import { FindingBudget } from '../../core/rule-answers/budget.js';
import type { RawFinding, RuleOutcome } from '../../core/rule-answers/shapes.js';
import { HEAVY_BYTES } from '../../core/report/limits.js';
import { points, withAmount } from '../../core/text/numbers.js';
import { cores, runnerLimit, spare } from '../machine/capacity.js';
import type { StepRecord } from '../machine/step-record.js';
import type { Lifetime } from '../processes/lifetime.js';
import type { RunnerProcess } from '../processes/runner-program.js';
import { ReadClock } from './clock.js';
import { RuleInRunner } from './rule-run.js';
import type { RuleRun } from '../../core/doors/rules.js';
import type { Driven, Shared } from './rule-run.js';
import { Runners } from './runners.js';
import type { Print } from './runners.js';
import type { OpenRunners, RuleTask } from '../../core/doors/rules.js';

// How long the rules of a run share the runners they have before more start: a runner takes about half of this to start, so the rules of a small check stay in one, and slow rules have twice the runners after each step, up to the limit.
const RUNNER_STEP_MS = 75;

export class RuleHost {
  private readonly shared: Shared;

  constructor({ record, lifetime, print }: { record: StepRecord; lifetime: Lifetime; print: Print }) {
    this.shared = { record, runners: new Runners(lifetime, print), reads: new ReadClock() };
  }

  async runRule(run: RuleRun): Promise<RuleOutcome> {
    const { outcome } = await new RuleInRunner(this.shared, run, null).drive();
    return outcome;
  }

  open(limit = cores()): OpenRunners {
    const room = spare();
    const held: Held = { idle: [], frugal: false };
    const closeIdle = async () => void (await Promise.all(held.idle.splice(0).map((runner) => this.shared.runners.close(runner))));
    return {
      // Each runner holds the text and the tree of a file it judges, so the longer the file, the fewer runners judge at once, and none of them keeps what it grew to.
      judge: async (tasks) => {
        const chars = longest(tasks);
        const most = runnerLimit(limit, room, chars);
        const fewer = chars > HEAVY_BYTES || most < runnerLimit(limit, room);
        if (fewer) await closeIdle();
        const outcomes = await new Lanes(this.shared, { tasks, limit: most, held }).outcomes();
        if (fewer || held.frugal) await closeIdle();
        return outcomes;
      },
      close: closeIdle,
    };
  }
}

// What stays from one portion of a run to the next: the runners no rule is in, and that the run came near its memory and so takes one runner at a time from then on.
interface Held {
  idle: RunnerProcess[];
  frugal: boolean;
}

// How a rule ended, and what it found, which counts toward the run only then.
interface Tried extends Driven {
  own: FindingBudget;
}

function longest(tasks: RuleTask[]): number {
  let most = 0;
  for (const { run } of tasks) for (const { text } of run.files) most = Math.max(most, text.length);
  return most;
}

function kept(run: RuleRun, own: FindingBudget, findings: RawFinding[]): RawFinding[] {
  let chars = 0;
  for (const finding of findings) chars += points(withAmount(finding.message, finding.amount));
  const into: RawFinding[] = [];
  const budget = run.budget ?? new FindingBudget();
  budget.take(run.rule, into, findings);
  const past = { count: own.total - findings.length, chars: own.chars - chars };
  if (past.count > 0 || past.chars > 0) budget.take(run.rule, into, past);
  return into;
}

// The rules of a run go through few runners, each taking one whole rule after another over the files of one portion, so a run of many rules starts far fewer processes than it has rules. Findings are taken from a runner that rules share, and so is a rule that passed its time limit there, since no other rule runs in that runner while it does and a second run would make the user wait twice. After any other end the rule runs once more in a runner of its own, and that result stands, so a crash or a wrong return names its rule exactly as it does alone. The findings of a rule count toward the run only once the rule has ended.
class Lanes {
  private readonly results: RuleOutcome[];
  private readonly again: number[] = [];
  private readonly all: Promise<void>[] = [];
  private readonly working = new Map<number, AbortController>();
  private next = 0;
  private opened = 0;
  private done = false;
  private isAlone = false;
  private more: NodeJS.Timeout | undefined;
  private failure: unknown = null;

  constructor(
    private readonly shared: Shared,
    private readonly work: { tasks: RuleTask[]; limit: number; held: Held },
  ) {
    this.results = new Array(work.tasks.length);
  }

  async outcomes(): Promise<RuleOutcome[]> {
    const drop = this.shared.record.holding(async () => this.saveMemory());
    this.open();
    try {
      for (let at = 0; at < this.all.length; at++) await this.all[at];
      // A rule given up by a runner that ended for memory after the last runner had no rule left to take.
      while (this.again.length > 0 && this.failure === null) await this.lane(this.opened++);
    } finally {
      this.done = true;
      clearTimeout(this.more);
      drop();
    }
    if (this.failure !== null) throw this.failure;
    return this.results;
  }

  // When the run comes near the memory it may hold, the thread that watches asks for what can be given back (src/adapters/machine/step-record.ts). The runners hold most of it, because each one keeps a heap of its own for as long as it runs.
  private saveMemory(): void {
    this.work.held.frugal = true;
    clearTimeout(this.more);
    const [, ...others] = [...this.working.keys()].sort((a, b) => a - b);
    for (const id of others) this.working.get(id)!.abort();
  }

  // Only as it goes does a rule about the whole project say which files it asks for. At its first long one the rules beside it give up, and run again once it has ended.
  private async alone(id: number): Promise<void> {
    this.isAlone = true;
    clearTimeout(this.more);
    const others = [...this.working].filter(([other]) => other !== id);
    for (const [, stop] of others) stop.abort();
    await Promise.all(others.map(([other]) => this.all[other]));
  }

  private readonly open = (): void => {
    const { tasks, limit, held } = this.work;
    for (let add = Math.max(this.opened, held.idle.length, 1); add > 0; add--) {
      const most = held.frugal || this.isAlone ? 1 : Math.min(limit, tasks.length);
      if (this.done || this.next >= tasks.length || this.opened >= most) return;
      this.all.push(
        this.lane(this.opened++).catch((error: unknown) => {
          this.failure ??= error ?? new Error('a runner of script rules failed');
        }),
      );
    }
    this.more = setTimeout(this.open, RUNNER_STEP_MS);
  };

  private take(): number | undefined {
    return this.again.shift() ?? (this.next < this.work.tasks.length ? this.next++ : undefined);
  }

  private async lane(id: number): Promise<void> {
    const { held } = this.work;
    let runner = held.idle.pop() ?? null;
    const stop = new AbortController();
    this.working.set(id, stop);
    try {
      for (let index = this.take(); index !== undefined; index = this.take()) {
        const { run, notStarted } = this.work.tasks[index]!;
        const early = notStarted?.() ?? null;
        if (early !== null) {
          this.results[index] = early;
          continue;
        }
        const tried: Tried = await this.tried({ ...run, giveUp: stop.signal, alone: () => this.alone(id) }, runner);
        runner = tried.runner;
        if (tried.gaveUp === true) {
          this.again.unshift(index);
          return;
        }
        if (held.frugal && runner !== null) {
          await this.shared.runners.close(runner);
          runner = null;
        }
        const { outcome, own } = tried;
        this.results[index] = 'findings' in outcome ? { ...outcome, findings: kept(run, own, outcome.findings) } : outcome;
      }
    } finally {
      this.working.delete(id);
      if (runner !== null) held.idle.push(runner);
    }
  }

  // A rule that runs again gives up its runner like any other, or one that asks for a long file would wait for it while it waits for its turn to read.
  private async tried(run: RuleRun, held: RunnerProcess | null): Promise<Tried> {
    const drive = async (how: Partial<RuleRun>, runner: RunnerProcess | null): Promise<Tried> => {
      const own = new FindingBudget();
      return { ...(await new RuleInRunner(this.shared, { ...run, ...how, budget: own }, runner).drive()), own };
    };
    const first = await drive({ shared: true }, held);
    const isAgain = held !== null && 'crash' in first.outcome && first.timed !== true && !run.signal?.aborted;
    if (!isAgain) return first;
    const second = await drive({ quiet: true }, null);
    // What it found before it failed counts too, but not what it found before it gave up, since it runs once more.
    const { total: count, chars } = second.own;
    if (!('findings' in second.outcome) && second.gaveUp !== true) run.budget?.take(run.rule, [], { count, chars });
    return second;
  }
}
