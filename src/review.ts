import { setTimeout as sleep } from 'node:timers/promises';
import type { Law } from './core/law/law.js';
import type { ReviewerRule } from './core/law/rule-files.js';
import type { ErrorItem } from './core/report/shapes.js';
import { checkAnswer } from './core/review/answer.js';
import type { AnswerFinding } from './core/review/answer.js';
import { buildPrompt, FRAME, size } from './core/review/prompt.js';
import type { Provider } from './core/review/provider.js';
import { reviewKey } from './core/review/review-key.js';
import type { ReviewerConfig } from './core/settings/settings.js';
import { splitLines } from './core/text/lines.js';
import { waivedLines } from './core/waivers/waivers.js';
import type { Waiver } from './core/waivers/waivers.js';
import { record } from './thread.js';
import { hide } from './keys.js';
import { contextOf } from './rules.js';
import type { Companions } from './rules.js';
import { keptFailure } from './adapters/verdicts/failures.js';
import type { Passes } from './adapters/verdicts/passes.js';

// What the reviews of one run share.
export interface ReviewRun {
  root: string;
  law: Law;
  config: ReviewerConfig;
  reviewers: Map<string, ReviewerRule>;
  companions: Companions;
}

export interface ReviewedFile {
  path: string;
  text: string;
  waivers: Waiver[];
}

export type ReviewState =
  | { state: 'reviewed' }
  | { state: 'failed'; findings: AnswerFinding[] }
  | { state: 'too-large'; characters: number }
  | { state: 'not-reviewed'; ask: Ask };

export interface Review {
  // The key and the rule, as a line of the verdicts file holds them.
  pair: string;
  // Sends nothing and reads no verdict.
  asked(): { ask: Ask; characters: number };
  // With again, a failure kept from an earlier run does not count.
  state(passes: Passes, again?: boolean): ReviewState;
}

// The one place that puts together what the reviewer judges: the same parts make the key of a verdict and the prompt, so no command can hold a file reviewed that another holds not reviewed.
export function reviewOf(run: ReviewRun, file: ReviewedFile, rule: string): Review {
  const reviewer = run.reviewers.get(rule)!;
  const { config } = run;
  const parts = { why: run.law.rules.get(rule)!.why, ruleText: reviewer.text, context: contextOf(reviewer, run.companions, rule, file.path), filePath: file.path, fileText: file.text, waived: waivedLines(file.waivers, rule) };
  const key = reviewKey({ ...parts, frame: FRAME, ruleId: rule, companion: reviewer.companion });
  const pair = `${key} ${rule}`;
  const asked = () => {
    const prompt = buildPrompt(parts);
    const ask: Ask = { file: file.path, rule, key, prompt, lineCount: splitLines(file.text).length, waived: new Set(parts.waived) };
    return { ask, characters: size(prompt) };
  };
  const state = (passes: Passes, again = false): ReviewState => {
    if (passes.has(pair)) return { state: 'reviewed' };
    const findings = again ? null : keptFailure(run.root, key, rule, splitLines(file.text).length);
    if (findings !== null) return { state: 'failed', findings };
    const { ask, characters } = asked();
    if (characters > config.maxChars) {
      return { state: 'too-large', characters };
    }
    return { state: 'not-reviewed', ask };
  };
  return { pair, asked, state };
}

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

export interface Ask {
  file: string;
  rule: string;
  key: string;
  prompt: string;
  lineCount: number;
  waived: Set<number>;
}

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

export function preflight(provider: Provider | null, config: ReviewerConfig, cap: number, count: number, review: string): ErrorItem[] {
  const errors: ErrorItem[] = [];
  if (provider === null) {
    errors.push({
      code: 'reviewer-not-configured',
      file: null,
      line: null,
      message: 'no reviewer.provider is set in .lawcheck/config.yaml',
      next: `ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml, then run ${review}`,
    });
  }
  if (count > cap) {
    errors.push({
      code: 'too-many-reviews',
      file: null,
      line: null,
      message: `this run needs ${count} reviewer calls and may send ${cap}`,
      next: `${count} reviewer calls are needed and the limit is ${cap}; raising reviewer.max_calls or --max-calls is the user's decision`,
    });
  }
  if (provider !== null) {
    const problem = provider.ready();
    if (problem !== null) {
      errors.push({
        code: 'reviewer-unreachable',
        file: null,
        line: null,
        message: `${config.provider} cannot be called: ${problem}`,
        next: `${provider.fix()}, then run ${review}`,
      });
    }
  }
  return errors;
}

export function remaining(findings: AnswerFinding[], waived: Set<number>): AnswerFinding[] {
  return findings.filter((finding) => finding.line === null || !waived.has(finding.line));
}

export async function call<A extends Ask>(asks: A[], provider: Provider, writer: Recorder, options: CallOptions): Promise<Calls> {
  const answered: Answered[] = [];
  const failed: Failed[] = [];
  const delay = options.resendDelayMs ?? 2000;
  let sent = 0;
  let started = 0;
  let stopped = false;

  const mayResend = () => sent + (stopped ? 0 : asks.length - started) < options.cap;

  const request = async (prompt: string) => {
    const deadline = Date.now() + (options.timeoutSeconds ?? Infinity) * 1000;
    sent++;
    let asked = await provider.ask(prompt);
    if ('failure' in asked && asked.resend !== false && mayResend()) {
      const wait = asked.resend === 'after-2s' ? delay : 0;
      if (deadline - Date.now() - wait > 0) {
        if (wait > 0) await sleep(wait);
        const left = (deadline - Date.now()) / 1000;
        if (left > 0 && mayResend()) {
          sent++;
          asked = await provider.ask(prompt, left);
        }
      }
    }
    return asked;
  };

  const review = async (ask: A): Promise<void> => {
    let firstProblem: string | null = null;
    for (;;) {
      const asked = await request(ask.prompt);
      if ('failure' in asked) {
        stopped = true;
        failed.push({ ask, code: 'reviewer-unreachable', message: `${ask.rule}: ${hide(asked.failure)}`, fix: asked.fix });
        return;
      }
      record.step(`reading the answer of ${ask.rule} for ${ask.file}`);
      const checked = checkAnswer(asked.answer, ask.lineCount);
      if ('problem' in checked) {
        if (firstProblem === null && mayResend()) {
          firstProblem = hide(checked.problem);
          continue;
        }
        stopped = true;
        const message =
          firstProblem === null
            ? `${ask.rule}: the answer is no verdict (${hide(checked.problem)}), and the limit of calls leaves none to ask again`
            : `${ask.rule}: the answer is no verdict twice (${firstProblem}; then ${hide(checked.problem)})`;
        failed.push({ ask, code: 'reviewer-bad-answer', message });
        return;
      }
      const findings = checked.findings.map((finding) => ({ ...finding, message: hide(finding.message) }));
      if (remaining(findings, ask.waived).length === 0) await writer.pass(ask.key, ask.rule);
      else await writer.failure(ask.key, ask.rule, findings);
      answered.push({ ask, findings, answer: hide(asked.answer) });
      return;
    }
  };

  let next = 0;
  const worker = async () => {
    while (!stopped && next < asks.length) {
      const ask = asks[next++]!;
      started++;
      await review(ask);
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.parallel, asks.length) }, worker));
  await writer.done();
  return { answered, failed, sent };
}
