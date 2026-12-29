import { entryOf, fixPlace, isCode } from '../report/codes.js';
import { raiseStep, settingName, thenRun } from '../report/next-steps.js';
import type { Finding, Next, Report } from '../report/shapes.js';
import type { Hide } from '../review/masking.js';
import type { ReviewerConfig } from '../settings/settings.js';
import { plural } from '../text/numbers.js';

export function blocking(report: Report): Finding[] {
  return [...report.findings, ...report.debt].filter((f) => f.severity === 'error');
}

export function fixNext({ code, file, line, message }: Finding, hide: Hide, from?: ReviewerConfig['from']): string {
  const found = { file: hide(file), line, message, command: 'check', from };
  return isCode(code) ? entryOf(code).next(found) : fixPlace(found);
}

// The change may have broken nothing, so the step names the rule and what is wrong, and no place to edit.
function projectNext({ code, file, message, project }: Finding, hide: Hide): string {
  return `make the project keep the rule ${code}: ${project === 'file' ? `${hide(file)} ` : ''}${hide(message)}`;
}

export interface Reviewing {
  config: ReviewerConfig;
  // The places of the settings of the reviewer that judges a rule.
  fromOf: (rule: string | null) => ReviewerConfig['from'];
  // The calls the review command would make, those of advisory rules included.
  calls: number;
  cap: number;
  review: string;
  hide: Hide;
}

export function nextOf(report: Report, { config, fromOf, calls, cap, review, hide }: Reviewing): Next | null {
  const stopping = blocking(report);
  if (stopping.length === 0) return null;
  const other = stopping.find((f) => f.code !== 'not-reviewed' && f.project === undefined);
  if (other !== undefined) return { command: null, text: fixNext(other, hide, fromOf(other.rule)) };
  const broken = stopping.find((f) => f.project !== undefined);
  if (broken !== undefined) return { command: null, text: projectNext(broken, hide) };
  if (config.provider === null) {
    return { command: null, text: thenRun('ask the user to set reviewer.provider and reviewer.model in .lawcheck/config.yaml', review) };
  }
  if (calls > cap) {
    return { command: null, text: `${calls} reviewer calls are needed and ${settingName('max_calls', config.from)} is ${cap}; ${raiseStep('max_calls', config.from)}` };
  }
  return { command: review, text: `${review}  (${plural(calls, 'reviewer call')})` };
}
