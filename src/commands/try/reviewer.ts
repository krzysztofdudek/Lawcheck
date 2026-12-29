import { errorItem, Stop } from '../../core/report/errors.js';
import { andThen } from '../../core/report/next-steps.js';
import { cleanMessage } from '../../core/review/answer.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import { plural } from '../../core/text/numbers.js';
import type { TriedFinding, TriedRun } from '../../output/try.js';
import type { CommandContext } from '../../steps/running/command.js';
import { providerOf } from '../../steps/running/provider.js';
import { callAll, labelOf, NO_RECORD, preflight, remaining } from '../../steps/running/review-calls.js';
import type { Answered, Calls } from '../../steps/running/review-calls.js';
import type { Ask } from '../../steps/running/portion/review-state.js';
import { present } from '../../core/text/present.js';

export interface Prompted {
  ask: Ask;
  characters: number;
}

interface Attempt extends Prompted {
  attempt: number;
}

function attemptsOf(prompts: Prompted[], times: number): Attempt[] {
  const attempts: Attempt[] = [];
  for (const { ask, characters } of prompts) {
    for (let attempt = 1; attempt <= times; attempt++) attempts.push({ ask: { ...ask }, attempt, characters });
  }
  return attempts;
}

export function dryRuns(prompts: Prompted[], times: number): TriedRun[] {
  return attemptsOf(prompts, times).map(({ ask, attempt, characters }) => {
    return { file: ask.file, attempt, verdict: null, findings: [], waived: 0, answer: null, prompt_chars: characters };
  });
}

function failedCalls({ failed, sent }: Calls): Stop {
  const again = 'run the same command again; try keeps no answer, so it makes every call again';
  const errors = failed.map(({ code, ask, message, fix }) => {
    return errorItem(code, message, { file: ask.file, next: fix === undefined ? again : andThen(fix, again) });
  });
  return new Stop(errors, sent);
}

export interface Trial {
  prompts: Prompted[];
  times: number;
  config: ReviewerConfig;
  maxCalls: number | null;
  severity: TriedFinding['severity'];
}

function triedRun({ attempt, characters }: Attempt, { ask, findings, answer }: Answered, severity: TriedFinding['severity']): TriedRun {
  const left = remaining(findings, ask.waived);
  return {
    file: ask.file,
    attempt,
    verdict: left.length === 0 ? 'pass' : 'fail',
    findings: left.map(({ line, message }) => {
      const shown = { message: cleanMessage(message), amount: null, severity, scope: 'file' as const };
      return line === null ? shown : { line, ...shown };
    }),
    waived: findings.length - left.length,
    answer,
    prompt_chars: characters,
  };
}

export async function callRuns({ tools, warn }: CommandContext, trial: Trial): Promise<{ runs: TriedRun[]; calls: number }> {
  const { prompts, times, config, maxCalls, severity } = trial;
  const count = prompts.length * times;
  const cap = maxCalls ?? config.maxCalls;
  const provider = providerOf(tools, config, tools.env);
  const group = { config, provider };
  // --times takes any number, so the calls are counted against the limit before a list of them is made.
  const blocked = preflight({ groups: [group], config, cap, count, again: 'lawcheck check' });
  if (blocked.length > 0) throw new Stop(blocked);
  warn?.(`lawcheck: ${plural(count, 'reviewer call')} to ${labelOf(config)}`);
  const attempts = attemptsOf(prompts, times);
  const groups = [{ config, provider: present(provider), asks: attempts.map(({ ask }) => ask) }];
  const calls = await callAll(tools, { groups, writer: NO_RECORD, options: { cap } });
  if (calls.failed.length > 0) throw failedCalls(calls);
  const attemptOf = new Map(attempts.map((one) => [one.ask, one]));
  return { runs: calls.answered.map((answered) => triedRun(present(attemptOf.get(answered.ask)), answered, severity)), calls: calls.sent };
}
