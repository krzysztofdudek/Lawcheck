import { entryOf, fixPlace, isCode } from '../report/codes.js';
import { thenRun } from '../report/next-steps.js';
import type { Finding, Next, Report } from '../report/shapes.js';
import type { Hide } from '../review/masking.js';
import type { ReviewerConfig } from '../settings/settings.js';
import { plural } from '../text/numbers.js';

export function blocking(report: Report): Finding[] {
  return [...report.findings, ...report.debt].filter((f) => f.severity === 'error');
}

export function fixNext({ code, file, line, message }: Finding, hide: Hide): string {
  const found = { file: hide(file), line, message, command: 'check' };
  return isCode(code) ? entryOf(code).next(found) : fixPlace(found);
}

export interface Reviewing {
  config: ReviewerConfig;
  // The most reviewer calls the run may send.
  cap: number;
  // The command that asks the reviewer what this run left open.
  review: string;
  hide: Hide;
}

export function nextOf(report: Report, { config, cap, review, hide }: Reviewing): Next | null {
  const stopping = blocking(report);
  if (stopping.length === 0) return null;
  const other = stopping.find((f) => f.code !== 'not-reviewed');
  if (other !== undefined) return { command: null, text: fixNext(other, hide) };
  const count = stopping.length;
  if (config.provider === null) {
    return { command: null, text: thenRun('ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml', review) };
  }
  if (count > cap) {
    return { command: null, text: `${count} reviewer calls are needed and reviewer.max_calls is ${cap}; raising the limit is the user's decision` };
  }
  return { command: review, text: `${review}  (${plural(count, 'reviewer call')})` };
}
