import { version } from './adapters/own-files/package.js';
import { findProgram } from './adapters/processes/find-program.js';
import { check } from './commands/check/check.js';
import { docs } from './commands/docs/docs.js';
import { doctor } from './commands/doctor/doctor.js';
import { explain } from './commands/explain/explain.js';
import { init } from './commands/init/init.js';
import { prime } from './commands/prime/prime.js';
import { tryRule } from './commands/try/try.js';
import { internalError, usage } from './core/report/errors.js';
import { safeJson, safeText } from './core/text/escapes.js';
import { hiddenJson, hide, useKeys } from './keys.js';
import { renderErrors } from './output/errors.js';
import { PROGRAM_USAGE, USAGE } from './output/usage.js';
import { runtimeNow } from './runtime.js';
import { commandNamed, readArguments } from './steps/opening/args.js';
import type { CommandName } from './steps/opening/args.js';
import { environmentRefusal, gitNow } from './steps/opening/environment.js';
import type { Runtime } from './steps/opening/environment.js';
import type { Answer, Command, Result } from './steps/running/command.js';
import { git, tools } from './thread.js';

export interface ProgramContext {
  cwd: string;
  env: NodeJS.ProcessEnv;
  warn?: (line: string) => void;
  runtime?: Runtime;
}

const COMMANDS: Record<CommandName, Command> = { init, prime, check, explain, try: tryRule, docs, doctor };

// given stands in for the command check.
export async function main(argv: string[], context: ProgramContext, given: Command = check): Promise<Result> {
  useKeys(context.env);
  const json = argv.includes('--json');
  const answer = await answerTo(argv, context, { ...COMMANDS, check: given });
  const { code, stdout } = 'errors' in answer ? ofErrors(answer, commandNamed(argv), json) : answer;
  return { code, stdout: json ? safeJson(hiddenJson(stdout)) : safeText(stdout) };
}

function ofErrors({ errors, calls = 0 }: Exclude<Answer, Result>, command: CommandName | null, json: boolean): Result {
  return { code: 2, stdout: renderErrors(errors, { json, hide, command, calls }) };
}

function printedAtOnce(argv: string[]): string | null {
  if (argv.length === 1 && argv[0] === '--version') return version() + '\n';
  if (argv.length === 1 && argv[0] === '--help') return PROGRAM_USAGE;
  const command = commandNamed(argv);
  return argv.length === 2 && argv[1] === '--help' && command !== null ? USAGE[command] : null;
}

async function answerTo(argv: string[], { cwd, env, warn, ...context }: ProgramContext, commands: typeof COMMANDS): Promise<Answer> {
  try {
    const printed = printedAtOnce(argv);
    if (printed !== null) return { code: 0, stdout: printed };
    const read = readArguments(argv);
    if ('problem' in read) return { errors: usage(read.problem).errors };
    const { command } = read.arguments;
    const runtime = context.runtime ?? runtimeNow();
    if (command !== 'docs' && command !== 'doctor') {
      const refused = environmentRefusal(runtime, () => gitNow(git, cwd));
      if (refused !== null) return { errors: [refused] };
    }
    const programAt = (name: string) => findProgram(name, env);
    return await commands[command](read.arguments, { cwd, json: argv.includes('--json'), tools, runtime, version, programAt, warn });
  } catch (error) {
    return { errors: [internalError(error)] };
  }
}
