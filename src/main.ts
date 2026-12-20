import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { version } from './adapters/own-files/package.js';
import { blocking } from './core/judgement/next.js';
import { CODES } from './core/report/codes.js';
import type { ErrorItem, Report } from './core/report/shapes.js';
import { safeJson, safeText } from './core/text/escapes.js';
import { firstLine } from './core/text/lines.js';
import { bytesOfName } from './core/text/names.js';
import { git, record } from './thread.js';
import { check } from './check.js';
import type { CheckOptions, CheckOutcome } from './check.js';
import { renderErrors, renderReport } from './output.js';
import { sarifLog } from './output/sarif.js';
import { showPrefix } from './adapters/git/questions.js';
import { COMMANDS, numberFlag, readArguments, textFlag } from './steps/opening/args.js';
import type { Arguments, CommandName } from './steps/opening/args.js';
import { locate } from './steps/opening/root.js';
import { hiddenJson, hide, useKeys } from './keys.js';
import { errorResult, PROGRAM_USAGE, usageError, USAGE } from './args.js';
import type { CheckContext, Result } from './args.js';

export { version };
export type { Result };
import { init } from './init.js';
import { prime } from './prime.js';
import { explain } from './explain.js';
import { tryRule } from './try.js';
import { docs } from './docs.js';
import { doctor } from './doctor.js';
import { environmentRefusal, gitNow, runtimeNow } from './environment.js';


export type Command = (options: CheckOptions, context: CheckContext) => Promise<CheckOutcome>;


export function parseArguments(argv: string[]): { options: CheckOptions } | { problem: string } {
  const read = readArguments(argv);
  if ('problem' in read) return { problem: read.problem };
  if (read.arguments.command !== 'check') return { problem: `the command '${read.arguments.command}' is not check` };
  return checkOptions(read.arguments);
}

function checkOptions(args: Arguments): { options: CheckOptions } | { problem: string } {
  const review = args.flags.has('--review');
  if (args.words.length > 0 && ['--full', '--strict', '--base', '--law-from', '--review', '--again', '--max-calls', '--sarif'].some((flag) => args.flags.has(flag))) {
    return { problem: 'paths go with --json alone' };
  }
  if (!review && args.flags.has('--again')) return { problem: 'the flag --again works only with --review' };
  if (!review && args.flags.has('--max-calls')) return { problem: 'the flag --max-calls works only with --review' };
  return { options: { full: args.flags.has('--full') || args.flags.has('--strict'), strict: args.flags.has('--strict'), base: textFlag(args, '--base'), lawFrom: textFlag(args, '--law-from'), review, again: args.flags.has('--again'), maxCalls: numberFlag(args, '--max-calls'), paths: args.words } };
}

// GitHub places a result by its path from the top of the repository, and the report names each file from the folder that holds .lawcheck.
function writeSarif(path: string, report: Report, cwd: string): ErrorItem | null {
  const prefix = Buffer.from(showPrefix(git, locate(git, cwd)), 'utf8');
  const findings = [...report.findings, ...report.debt].map((finding) => ({ ...finding, message: hide(finding.message), why: hide(finding.why) }));
  const log = sarifLog(findings, CODES, { version: version(), pathBytes: (file) => Buffer.concat([prefix, bytesOfName(hide(file))]) });
  try {
    writeFileSync(resolve(cwd, path), safeJson(log));
    return null;
  } catch (error) {
    return { code: 'file-unwritable', file: path, line: null, message: `cannot be written (${(error as NodeJS.ErrnoException).code ?? 'an error'})` };
  }
}

function internal(error: unknown): ErrorItem {
  return { code: 'internal', file: null, line: null, message: firstLine(error) || 'an unknown failure' };
}

export type Handler = (args: Arguments, context: CheckContext, json: boolean) => Promise<Result>;

const HANDLERS: Record<Exclude<CommandName, 'check'>, Handler> = { init, prime, explain, try: tryRule, docs, doctor };

export async function main(argv: string[], context: CheckContext, command: Command = check): Promise<Result> {
  useKeys(context.env);
  const result = await run(argv, context, command);
  return { ...result, stdout: argv.includes('--json') ? safeJson(hiddenJson(result.stdout)) : safeText(result.stdout) };
}

async function run(argv: string[], context: CheckContext, command: Command): Promise<Result> {
  const json = argv.includes('--json');
  const named = (COMMANDS as readonly string[]).includes(argv[0] ?? '') ? argv[0]! : null;
  try {
    if (argv.length === 1 && argv[0] === '--version') return { code: 0, stdout: version() + '\n' };
    if (argv.length === 1 && argv[0] === '--help') return { code: 0, stdout: PROGRAM_USAGE };
    if (argv.length === 2 && named !== null && argv[1] === '--help') return { code: 0, stdout: USAGE[named as CommandName] };
    const read = readArguments(argv);
    if ('problem' in read) return usageError(read.problem, json, read.command);
    const args = read.arguments;
    if (args.command !== 'docs' && args.command !== 'doctor') {
      const refused = environmentRefusal(context.runtime ?? runtimeNow(), () => gitNow(context.cwd));
      if (refused !== null) return { code: 2, stdout: renderErrors([refused], json, args.command) };
    }
    if (args.command !== 'check') return await HANDLERS[args.command](args, context, json);
    const parsed = checkOptions(args);
    if ('problem' in parsed) return usageError(parsed.problem, json, 'check');
    const outcome = await command(parsed.options, context);
    if ('errors' in outcome) return { code: 2, stdout: renderErrors(outcome.errors, json, 'check', Infinity, outcome.calls) };
    const sarif = textFlag(args, '--sarif');
    if (sarif !== null) {
      record.step('writing the SARIF file');
      const unwritten = writeSarif(sarif, outcome.report, context.cwd);
      if (unwritten !== null) return errorResult([unwritten], json, 'check', outcome.report.reviews?.calls_made ?? 0);
    }
    record.step('writing the report');
    const rendered = renderReport(outcome.report, json);
    return { code: blocking(outcome.report).length > 0 ? 1 : 0, stdout: rendered };
  } catch (error) {
    return { code: 2, stdout: renderErrors([internal(error)], json, named) };
  }
}
