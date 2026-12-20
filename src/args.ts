import { renderErrors } from './output.js';
import type { ErrorItem } from './core/report/shapes.js';
import type { Runtime } from './environment.js';
import type { CommandName } from './steps/opening/args.js';

export interface Result {
  code: number;
  stdout: string;
}

export function usageError(problem: string, json: boolean, command: string | null): Result {
  return errorResult([{ code: 'usage', file: null, line: null, message: problem }], json, command);
}

export function errorResult(errors: ErrorItem[], json: boolean, command: string | null, calls = 0): Result {
  return { code: 2, stdout: renderErrors(errors, json, command, Infinity, calls) };
}

export function documentOf(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

export const PROGRAM_USAGE = [
  'usage: lawcheck <command> [<arguments>] [--json]',
  '  init  starts a law in the current directory',
  '  prime  prints what a coding agent reads at the start of a session',
  '  check  checks the files of this change, or the files named, against the law',
  '  explain  says why a file, a type or a rule has the law it has',
  '  try  runs one rule on chosen files and records nothing',
  '  docs  prints the reference, one topic at a time',
  '  doctor  says what is wrong with this setup',
  '',
].join('\n');

export const USAGE: Record<CommandName, string> = {
  init: [
    'usage: lawcheck init [--json]',
    '',
    'Starts a law in the current directory: writes .lawcheck/law.yaml and .lawcheck/.gitignore when they are absent.',
    '',
    '  --json  print one JSON document',
    '',
  ].join('\n'),
  prime: [
    'usage: lawcheck prime [--json]',
    '',
    "Prints how to work with Lawcheck here, then this repository's law in short.",
    '',
    '  --json  print one JSON document',
    '',
  ].join('\n'),
  check: [
    'usage: lawcheck check [--full] [--strict] [--base <ref>] [--law-from <ref>] [--review [--again] [--max-calls <n>]] [--sarif <file>] [--json]',
    '       lawcheck check <path or pattern>... [--json]',
    '',
    'Checks the files of this change, or the files named, against .lawcheck/law.yaml.',
    '',
    '  <path or pattern>  judge these files, changed or not, and no others',
    '  --full             also judge the files outside the change, as debt',
    '  --strict           as --full, and debt fails the run as it would in the change',
    '  --base <ref>       the base of the change; else LAWCHECK_BASE, else a CI variable, else origin/HEAD',
    '  --law-from <ref>   judge by the law of this commit, read from git; no default',
    '  --review           ask the reviewer for the reviews that have no verdict',
    '  --again            with --review, ask again where a failure is cached',
    '  --max-calls <n>    with --review, the most requests this run sends',
    '  --sarif <file>     also write the findings to this file as SARIF 2.1.0',
    '  --json             print one JSON document',
    '',
    'Exit 0: no error. Exit 1: the code breaks the law. Exit 2: no conclusion.',
    '',
  ].join('\n'),
  explain: [
    'usage: lawcheck explain (<path> [--tree] | --type <id> | --rule <id>) [--json]',
    '',
    'Says why a file has the law it has, or explains a type or a rule. Runs no rule and writes nothing.',
    '',
    '  <path>       a file, a file that does not exist yet, or a directory',
    '  --tree       with a file, print its syntax tree as a script rule gets it',
    '  --type <id>  a type of the law, with its files',
    '  --rule <id>  a rule of the law, with the files it binds',
    '  --json       print one JSON document',
    '',
  ].join('\n'),
  try: [
    'usage: lawcheck try <rule> [<path or pattern>...] [--times <n>] [--dry-run] [--max-calls <n>] [--json]',
    '',
    'Runs one rule on chosen files, without a base, and writes nothing in the repository.',
    '',
    '  <path or pattern>  a file, a directory or a pattern; a script rule without one takes the files it binds',
    '  --times <n>        with a reviewer rule, ask about each file n times',
    '  --dry-run          with a reviewer rule, print the calls and make none',
    '  --max-calls <n>    with a reviewer rule, the most requests this run sends',
    '  --json             print one JSON document',
    '',
    'Exit 0: no finding. Exit 1: a finding. Exit 2: the run could not be made.',
    '',
  ].join('\n'),
  docs: [
    'usage: lawcheck docs [<topic>] [--json]',
    '',
    "Prints the tool's reference. Without a topic, lists the topics.",
    '',
    '  --json  print one JSON document',
    '',
  ].join('\n'),
  doctor: [
    'usage: lawcheck doctor [--base <ref>] [--reviewer] [--json]',
    '',
    'Says what is wrong with this setup, with one next step for each problem. Writes nothing.',
    '',
    '  --base <ref>  the base of the change; else LAWCHECK_BASE, else origin/HEAD',
    '  --reviewer    send the reviewer one small test request',
    '  --json        print one JSON document',
    '',
  ].join('\n'),
};

export interface CheckContext {
  cwd: string;
  env: NodeJS.ProcessEnv;
  warn?: (line: string) => void;
  runtime?: Runtime;
}
