import type { Hide } from '../../core/review/masking.js';
import { numberFlag, readArguments, textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';

export interface CheckOptions {
  full: boolean;
  strict: boolean;
  base: string | null;
  lawFrom: string | null;
  review: boolean;
  again: boolean;
  maxCalls: number | null;
  paths: string[];
}

const NOT_WITH_PATHS = ['--full', '--strict', '--base', '--law-from', '--review', '--again', '--max-calls', '--sarif'];

export function checkOptions(args: Arguments): { options: CheckOptions } | { problem: string } {
  const review = args.flags.has('--review');
  if (args.words.length > 0 && NOT_WITH_PATHS.some((flag) => args.flags.has(flag))) return { problem: 'paths go with --json alone' };
  if (!review && args.flags.has('--again')) return { problem: 'the flag --again works only with --review' };
  if (!review && args.flags.has('--max-calls')) return { problem: 'the flag --max-calls works only with --review' };
  return {
    options: {
      full: args.flags.has('--full') || args.flags.has('--strict'),
      strict: args.flags.has('--strict'), base: textFlag(args, '--base'),
      lawFrom: textFlag(args, '--law-from'),
      review,
      again: args.flags.has('--again'),
      maxCalls: numberFlag(args, '--max-calls'),
      paths: args.words,
    },
  };
}

export function parseArguments(argv: string[]): { options: CheckOptions } | { problem: string } {
  const read = readArguments(argv);
  if ('problem' in read) return { problem: read.problem };
  if (read.arguments.command !== 'check') return { problem: `the command '${read.arguments.command}' is not check` };
  return checkOptions(read.arguments);
}

function againstPart({ base, lawFrom }: CheckOptions, hide: Hide): string {
  return `${base === null ? '' : ` --base ${hide(base)}`}${lawFrom === null ? '' : ` --law-from ${hide(lawFrom)}`}`;
}

export function againCommand(options: CheckOptions, hide: Hide): string {
  const { full, strict, review } = options;
  return `lawcheck check${full ? ' --full' : ''}${strict ? ' --strict' : ''}${review ? ' --review' : ''}${againstPart(options, hide)}`;
}

export function reviewCommand(options: CheckOptions, hide: Hide): string {
  return `lawcheck check${options.strict ? ' --strict' : ''} --review${againstPart(options, hide)}`;
}
