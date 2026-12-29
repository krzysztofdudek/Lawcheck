import { Stop } from '../../../core/report/errors.js';
import { thenCheck } from '../../../core/report/next-steps.js';
import type { ErrorItem } from '../../../core/report/shapes.js';
import { tooManyFindings } from '../../../core/rule-answers/budget.js';
import type { FindingBudget } from '../../../core/rule-answers/budget.js';
import { slowMessage } from '../../../core/rule-answers/outcome-error.js';

// The steps of a portion in their order. The error a run reports is the one of the earliest step, whichever portion met it, so the size of a portion does not decide what a run says.
export const STEP = { rules: 0, companions: 1, uses: 2, waivers: 3, reviews: 4, added: 5 } as const;

type Step = (typeof STEP)[keyof typeof STEP];

// A rule that never started is not a slow one, and where no rule was stopped on a file, the time went to those that ran before.
function nextOfUnstarted(errors: ErrorItem[]): string | undefined {
  const slow = errors.filter(({ code }) => code === 'rules-too-slow');
  if (slow.length === 0 || slow.some(({ message }) => message !== slowMessage('not started'))) return undefined;
  return thenCheck('make the rules that ran before these take less time, or ask the user to narrow the types that list them');
}

// A rule about the whole project that used up the time the rules share leaves none for the others, so each of them ends with its step.
function withOneCause(errors: ErrorItem[]): ErrorItem[] {
  const next = errors.find(({ code, next: own }) => code === 'rules-too-slow' && own !== undefined)?.next ?? nextOfUnstarted(errors);
  return next === undefined ? errors : errors.map((error) => (error.code === 'rules-too-slow' ? { ...error, next } : error));
}

export class Faults {
  // The last step that can still bring an error that comes before the ones known.
  private last = Infinity;
  private thrown: { error: unknown; step: Step } | null = null;
  private readonly byRule = new Map<Step, Map<string, ErrorItem>>();

  // Every rule that fails is named, once: after its fault the other rules still judge the later portions, and it judges none.
  ofRule(step: Step, rule: string, error: ErrorItem): void {
    const known = this.byRule.get(step) ?? new Map<string, ErrorItem>();
    this.byRule.set(step, known);
    if (!known.has(rule)) known.set(rule, error);
    // A rule that crashed leaves the later steps to run, so the findings of the others are still printed.
    if (step !== STEP.rules || error.code !== 'rule-crashed') this.stopAfter(step);
  }

  stopAfter(step: Step): void {
    this.last = Math.min(this.last, step);
  }

  hasFailed(step: Step, rule: string): boolean {
    return this.byRule.get(step)?.has(rule) === true;
  }

  // Runs a step unless an earlier one has failed, and null says that the run has a fault and no use for the rest.
  async at<T>(step: Step, work: () => Promise<T> | T): Promise<T | null> {
    if (step > this.last) return null;
    try {
      const done = await work();
      return step > this.last ? null : done;
    } catch (error) {
      this.thrown = { error, step };
      this.last = step - 1;
      if (this.last < 0) throw error;
      return null;
    }
  }

  // Called after the last portion, when every rule has had each file it could judge. The budget is the one of the script rules alone.
  end(rules?: FindingBudget): void {
    const crashes = withOneCause(this.errorsAt(STEP.rules));
    if (crashes.length > 0) throw new Stop(crashes);
    if (rules?.passed() === true) throw new Stop(tooManyFindings(rules));
    const { thrown } = this;
    const refused = withOneCause(this.errorsAt(STEP.companions));
    if (refused.length > 0 && thrown?.step !== STEP.companions) throw new Stop(refused);
    if (thrown !== null) throw thrown.error;
  }

  // Ends like end, but for script rules that crashed with nothing else wrong: it gives those back, to be reported beside the findings of the others.
  endBesideCrashes(rules: FindingBudget): Map<string, ErrorItem> {
    const known = this.byRule.get(STEP.rules);
    const alone = [...(known?.values() ?? [])].every(({ code }) => code === 'rule-crashed');
    const isSound = this.thrown === null && !rules.passed() && this.errorsAt(STEP.companions).length === 0;
    if (known !== undefined && alone && isSound) return known;
    this.end(rules);
    return new Map();
  }

  private errorsAt(step: Step): ErrorItem[] {
    return [...(this.byRule.get(step)?.values() ?? [])];
  }
}
