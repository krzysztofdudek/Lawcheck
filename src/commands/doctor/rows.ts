import type { Law } from '../../core/law/law.js';
import type { Kinds } from '../../core/law/rule-files.js';
import type { Read, TypedFile } from '../../core/law/typing.js';
import { placeOf } from '../../core/report/codes.js';
import { forCommand } from '../../core/report/next-steps.js';
import type { ErrorItem, Next } from '../../core/report/shapes.js';
import { sortErrors } from '../../core/report/sorting.js';
import type { Hide } from '../../core/review/masking.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { Check } from '../../output/doctor.js';
import { commandIn, nextOfErrors } from '../../output/next.js';
import type { Change } from '../../steps/opening/change.js';
import type { CommandContext } from '../../steps/running/command.js';
import { present } from '../../core/text/present.js';

export interface Inputs extends Pick<CommandContext, 'cwd' | 'tools' | 'runtime' | 'programAt'> {
  env: Record<string, string | undefined>;
  base: string | null;
  reviewer: boolean;
  grammarDir?: string;
  gitText?: () => string | null;
}

export interface Found {
  root: string | null;
  law: Law | null;
  kinds: Kinds | null;
  files: string[];
  read: Read | null;
  config: ReviewerConfig | null;
  named?: Map<string, ReviewerConfig> | null;
  // base of config.yaml, or undefined while the config is not read.
  baseSetting?: string | null;
  typed: TypedFile[];
  change: Change | null;
}

export type Row = Omit<Check, 'id'>;

export type CheckStep = (inputs: Inputs, found: Found) => Row | Promise<Row>;

export function stepTo(text: string, given?: string): Next {
  return { command: commandIn(text, given), text };
}

export function ok(message: string): Row {
  return { state: 'ok', message, next: null };
}

export function note(message: string, next: Next, details: string[] = []): Row {
  return { state: 'note', message, ...(details.length === 0 ? {} : { details }), next };
}

export function fail(message: string, next: Next, details: string[] = []): Row {
  return { state: 'fail', message, ...(details.length === 0 ? {} : { details }), next };
}

export function failOf(errors: ErrorItem[], hide: Hide): Row {
  const first = present(sortErrors(errors)[0]);
  const place = placeOf(first.file, first.line);
  const more = errors.length > 1 ? `; and ${errors.length - 1} more` : '';
  return fail(`${place === null ? '' : `${place}  `}${first.message}${more}`, stepTo(nextOfErrors(errors, 'doctor', hide), first.command));
}

export function doctorStep({ next, command }: ErrorItem): Next {
  return stepTo(forCommand(present(next), 'doctor'), command);
}
