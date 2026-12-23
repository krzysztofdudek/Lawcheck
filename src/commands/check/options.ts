import type { Hide } from '../../core/review/masking.js';
import { numberFlag, readArguments, textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';

export interface CheckOptions {
  full: boolean;
  strict: boolean;
  base: string | null;
  lawFrom: string | null;
  // The folder --law names, or null.
  law: string | null;
  tap: boolean;
  review: boolean;
  again: boolean;
  maxCalls: number | null;
  paths: string[];
}

const LAW_TWICE = '--law and --law-from each name the law that judges; give one';
const LAW_REVIEW = '--review does not go with --law, since a pass is recorded for the law in force; lawcheck try <rule> <file> --law <folder> asks the reviewer and records nothing';
const TAP_AND_JSON = '--tap and --json each choose the output; give one';
const TAP_WITH_PATHS = '--tap judges every file and takes no paths';
const NOT_WITH_PATHS = ['--full', '--strict', '--base', '--law-from', '--review', '--again', '--max-calls', '--sarif'];

function tapProblem({ flags, words }: Arguments): string | null {
  if (flags.has('--json')) return TAP_AND_JSON;
  return words.length > 0 ? TAP_WITH_PATHS : null;
}

export function checkOptions(args: Arguments): { options: CheckOptions } | { problem: string } {
  const review = args.flags.has('--review');
  const tap = args.flags.has('--tap');
  const clash = tap ? tapProblem(args) : null;
  if (clash !== null) return { problem: clash };
  if (args.words.length > 0 && NOT_WITH_PATHS.some((flag) => args.flags.has(flag))) return { problem: 'a check of named files takes --law and --json alone' };
  if (args.flags.has('--law') && args.flags.has('--law-from')) return { problem: LAW_TWICE };
  if (args.flags.has('--law') && review) return { problem: LAW_REVIEW };
  if (!review && args.flags.has('--again')) return { problem: 'the flag --again works only with --review' };
  if (!review && args.flags.has('--max-calls')) return { problem: 'the flag --max-calls works only with --review' };
  return {
    options: {
      full: args.flags.has('--full') || args.flags.has('--strict') || tap,
      strict: args.flags.has('--strict'), base: textFlag(args, '--base'),
      lawFrom: textFlag(args, '--law-from'),
      law: textFlag(args, '--law'),
      tap,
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

function againstPart({ base, lawFrom, law }: CheckOptions, hide: Hide): string {
  return `${law === null ? '' : ` --law ${hide(law)}`}${base === null ? '' : ` --base ${hide(base)}`}${lawFrom === null ? '' : ` --law-from ${hide(lawFrom)}`}`;
}

export function againCommand(options: CheckOptions, hide: Hide): string {
  const { full, strict, review, tap } = options;
  const whole = tap ? ' --tap' : full ? ' --full' : '';
  return `lawcheck check${whole}${strict ? ' --strict' : ''}${review ? ' --review' : ''}${againstPart(options, hide)}`;
}

export function reviewCommand(options: CheckOptions, hide: Hide): string {
  return `lawcheck check${options.strict ? ' --strict' : ''} --review${againstPart(options, hide)}`;
}
