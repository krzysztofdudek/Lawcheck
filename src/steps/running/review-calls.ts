import { errorItem, Stop } from '../../core/report/errors.js';
import { thenRun } from '../../core/report/next-steps.js';
import { raiseStep } from '../../core/report/setting-steps.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { checkAnswer } from '../../core/review/answer.js';
import type { AnswerFinding } from '../../core/review/answer.js';
import type { Asked, Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { RunTools } from '../opening/run-tools.js';
import type { Ask } from './portion/review-state.js';
import { present } from '../../core/text/present.js';

type CallTools = Pick<RunTools, 'record' | 'hide' | 'machine'>;

export interface Recorder {
  pass(key: string, rule: string): Promise<void>;
  failure(key: string, rule: string, findings: AnswerFinding[]): Promise<void>;
  done(): Promise<unknown>;
}

export const NO_RECORD: Recorder = {
  pass: async () => undefined,
  failure: async () => undefined,
  done: async () => undefined,
};

export interface Answered {
  ask: Ask;
  findings: AnswerFinding[];
  answer: string;
}

export interface Failed {
  ask: Ask;
  code: 'reviewer-unreachable' | 'reviewer-bad-answer';
  message: string;
  fix?: string;
}

export interface Calls {
  answered: Answered[];
  failed: Failed[];
  sent: number;
}

export interface CallOptions {
  cap: number;
  parallel: number;
  timeoutSeconds?: number;
  resendDelayMs?: number;
}

export interface Preflight {
  provider: Provider | null;
  config: ReviewerConfig;
  cap: number;
  count: number;
  again: string;
}

export function preflight({ provider, config, cap, count, again }: Preflight): ErrorItem[] {
  const errors: ErrorItem[] = [];
  const add = (code: Failed['code'] | 'reviewer-not-configured' | 'too-many-reviews', message: string, next: string) => errors.push(errorItem(code, message, { next }));
  if (provider === null) {
    const next = thenRun('ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml', again);
    add('reviewer-not-configured', 'no reviewer.provider is set in .lawcheck/config.yaml', next);
  }
  if (count > cap) {
    // A limit that is not the setting's came from --max-calls, which raising the setting does not change.
    const step = cap === config.maxCalls ? raiseStep('max_calls', config.from) : "raising reviewer.max_calls or --max-calls is the user's decision";
    const next = `${count} reviewer calls are needed and the limit is ${cap}; ${step}`;
    add('too-many-reviews', `this run needs ${count} reviewer calls and may send ${cap}`, next);
  }
  const problem = provider?.ready() ?? null;
  if (problem !== null) add('reviewer-unreachable', `${config.provider} cannot be called: ${problem}`, thenRun(present(provider).fix(), again));
  return errors;
}

export function remaining(findings: AnswerFinding[], waived: Set<number>): AnswerFinding[] {
  return findings.filter((finding) => finding.line === null || !waived.has(finding.line));
}

export interface CallJob {
  asks: Ask[];
  provider: Provider;
  writer: Recorder;
  options: CallOptions;
}

const RESEND_DELAY_MS = 2000;

class CallLoop {
  private readonly answered: Answered[] = [];
  private readonly failed: Failed[] = [];
  private readonly unread: ErrorItem[] = [];
  private sent = 0;
  private started = 0;
  private stopped = false;

  constructor(
    private readonly tools: CallTools,
    private readonly job: CallJob,
  ) {}

  async run(): Promise<Calls> {
    const { asks, writer, options } = this.job;
    await Promise.all(Array.from({ length: Math.min(options.parallel, asks.length) }, () => this.work()));
    await writer.done();
    if (this.unread.length > 0) throw new Stop(this.unread, this.sent);
    return { answered: this.answered, failed: this.failed, sent: this.sent };
  }

  private async work(): Promise<void> {
    const { asks } = this.job;
    while (!this.stopped && this.started < asks.length) await this.review(present(asks[this.started++]));
  }

  private mayResend(): boolean {
    const { started, job: { asks, options } } = this;
    return this.sent + (this.stopped ? 0 : asks.length - started) < options.cap;
  }

  private async request(prompt: string): Promise<Asked> {
    const { provider, options } = this.job;
    const { machine } = this.tools;
    const deadline = machine.now() + (options.timeoutSeconds ?? Infinity) * 1000;
    this.sent++;
    const asked = await provider.ask(prompt);
    if (!('failure' in asked) || asked.resend === false || !this.mayResend()) return asked;
    const wait = asked.resend === 'after-2s' ? (options.resendDelayMs ?? RESEND_DELAY_MS) : 0;
    if (deadline - machine.now() - wait <= 0) return asked;
    if (wait > 0) await machine.sleep(wait);
    const left = (deadline - machine.now()) / 1000;
    if (left <= 0 || !this.mayResend()) return asked;
    this.sent++;
    return provider.ask(prompt, left);
  }

  private fail(failed: Failed): void {
    this.stopped = true;
    this.failed.push(failed);
  }

  // A file that changed since it was judged ends the run, once the calls already sent are answered and kept.
  private promptOf(ask: Ask): string | null {
    try {
      return ask.prompt();
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      this.stopped = true;
      this.unread.push(...error.errors);
      return null;
    }
  }

  private async review(ask: Ask): Promise<void> {
    const { record, hide } = this.tools;
    const prompt = this.promptOf(ask);
    if (prompt === null) return;
    let firstProblem: string | null = null;
    for (;;) {
      const asked = await this.request(prompt);
      if ('failure' in asked) {
        return this.fail({ ask, code: 'reviewer-unreachable', message: `${ask.rule}: ${hide(asked.failure)}`, fix: asked.fix });
      }
      record.step(`reading the answer of ${ask.rule} for ${ask.file}`);
      const checked = checkAnswer(asked.answer, ask.lineCount);
      if (!('problem' in checked)) return this.keep(ask, checked.findings, asked.answer);
      const problem = hide(checked.problem);
      if (firstProblem !== null || !this.mayResend()) return this.fail({ ask, code: 'reviewer-bad-answer', message: noVerdict(ask, firstProblem, problem) });
      firstProblem = problem;
    }
  }

  private async keep(ask: Ask, found: AnswerFinding[], answer: string): Promise<void> {
    const { hide } = this.tools;
    const { writer } = this.job;
    const findings = found.map((finding) => ({ ...finding, message: hide(finding.message) }));
    if (remaining(findings, ask.waived).length === 0) await writer.pass(ask.key, ask.rule);
    else await writer.failure(ask.key, ask.rule, findings);
    this.answered.push({ ask, findings, answer: hide(answer) });
  }
}

function noVerdict({ rule }: Ask, first: string | null, problem: string): string {
  if (first === null) return `${rule}: the answer is no verdict (${problem}), and the limit of calls leaves none to ask again`;
  return `${rule}: the answer is no verdict twice (${first}; then ${problem})`;
}

export function callAll(tools: CallTools, job: CallJob): Promise<Calls> {
  return new CallLoop(tools, job).run();
}
