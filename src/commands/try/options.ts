import { usage } from '../../core/report/errors.js';
import { numberFlag, textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';

export interface TryOptions {
  id: string;
  words: string[];
  times: number | null;
  maxCalls: number | null;
  dryRun: boolean;
  law: string | null;
}

export function tryOptions(args: Arguments): TryOptions {
  const [id, ...words] = args.words;
  if (id === undefined) throw usage('try takes the id of a rule: lawcheck try <rule> [<path or pattern>...]');
  const times = numberFlag(args, '--times');
  if (times === 0) throw usage('the flag --times takes a number of at least 1');
  return { id, words, times, maxCalls: numberFlag(args, '--max-calls'), dryRun: args.flags.has('--dry-run'), law: textFlag(args, '--law') };
}

export function requireFlagsOf({ id, times, maxCalls, dryRun }: TryOptions, kind: 'script' | 'reviewer'): void {
  if (kind === 'script' && (times !== null || dryRun || maxCalls !== null)) {
    throw usage(`--times, --dry-run and --max-calls go only with a reviewer rule, and ${id} is a script rule`);
  }
  if (dryRun && maxCalls !== null) throw usage('--max-calls does not go with --dry-run, which makes no call');
}
