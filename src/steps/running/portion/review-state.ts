import type { Passes } from '../../../core/doors/verdicts.js';
import type { Law } from '../../../core/law/law.js';
import type { ReviewerRule } from '../../../core/law/rule-files.js';
import type { Read } from '../../../core/law/typing.js';
import type { AnswerFinding } from '../../../core/review/answer.js';
import { buildPrompt, FRAME, size } from '../../../core/review/prompt.js';
import type { PromptInput } from '../../../core/review/prompt.js';
import { reviewKey } from '../../../core/review/review-key.js';
import type { ReviewerConfig } from '../../../core/settings/settings.js';
import { decode, splitLines } from '../../../core/text/lines.js';
import { waivedLines } from '../../../core/waivers/waivers.js';
import type { Waiver } from '../../../core/waivers/waivers.js';
import { bytesOf } from '../../opening/work-files.js';
import { contextOf } from './companions.js';
import type { Companions, ContextFile } from './companions.js';
import { present } from '../../../core/text/present.js';

export interface ReviewRun {
  root: string;
  law: Law;
  config: ReviewerConfig;
  reviewers: Map<string, ReviewerRule>;
}

export interface PortionReviews extends ReviewRun {
  read: Read;
  companions: Companions;
}

export interface ReviewedFile {
  path: string;
  text: string;
  waivers: Waiver[];
}

export interface Ask {
  file: string;
  rule: string;
  key: string;
  // Built when it is sent, from the files read again, so a review that waits holds no text.
  prompt: () => string;
  lineCount: number;
  waived: Set<number>;
}

export type ReviewState =
  | { state: 'reviewed' }
  | { state: 'failed'; findings: AnswerFinding[] }
  | { state: 'too-large'; characters: number }
  | { state: 'not-reviewed'; ask: Ask };

export interface Review {
  // The key and the rule, as a line of the verdicts file holds them.
  pair: string;
  asked(): { ask: Ask; characters: number };
  state(passes: Passes, again?: boolean): ReviewState;
}

interface PromptSources {
  // What the run holds anyway.
  named: Omit<PromptInput, 'context' | 'fileText'>;
  own: ContextFile[];
  // What is read again.
  companions: string[];
}

// Outside the function that holds the texts, since a function made there would keep them for as long as the review waits.
function promptLater(read: Read, { named, own, companions }: PromptSources): () => string {
  const textOf = (path: string) => decode(bytesOf(read, path));
  return () => {
    const context = [...own, ...companions.map((path) => ({ path, text: textOf(path) }))];
    return promptOf({ ...named, context, fileText: textOf(named.filePath) });
  };
}

function promptOf(parts: PromptInput): string {
  return buildPrompt(parts);
}

// The one place that puts together what the reviewer judges: the same parts make the key of a verdict and the prompt, so no command can hold a file reviewed that another holds not reviewed.
export function reviewOf(run: PortionReviews, file: ReviewedFile, rule: string): Review {
  const reviewer = present(run.reviewers.get(rule));
  const { config } = run;
  const { why } = present(run.law.rules.get(rule));
  const named = { why, ruleText: reviewer.text, filePath: file.path, waived: waivedLines(file.waivers, rule) };
  const context = contextOf(reviewer, run.companions, rule, file.path);
  const parts = { ...named, context, fileText: file.text };
  const key = reviewKey({ ...parts, frame: FRAME, ruleId: rule, companion: reviewer.companion });
  const pair = `${key} ${rule}`;
  const asked = () => {
    const companions = context.slice(reviewer.context.length).map(({ path }) => path);
    const prompt = promptLater(run.read, { named, own: reviewer.context, companions });
    const ask: Ask = { file: file.path, rule, key, prompt, lineCount: splitLines(file.text).length, waived: new Set(parts.waived) };
    return { ask, characters: size(promptOf(parts)) };
  };
  const state = (passes: Passes, again = false): ReviewState => {
    if (passes.has(pair)) return { state: 'reviewed' };
    const findings = again ? null : passes.keptFailure(key, rule, splitLines(file.text).length);
    if (findings !== null) return { state: 'failed', findings };
    const { ask, characters } = asked();
    if (characters > config.maxChars) {
      return { state: 'too-large', characters };
    }
    return { state: 'not-reviewed', ask };
  };
  return { pair, asked, state };
}
