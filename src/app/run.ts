import { check } from '../commands/check/check.js';
import { docs } from '../commands/docs/docs.js';
import { doctor } from '../commands/doctor/doctor.js';
import { explain } from '../commands/explain/explain.js';
import { guard } from '../commands/guard/guard.js';
import { init } from '../commands/init/init.js';
import { prime } from '../commands/prime/prime.js';
import { tryRule } from '../commands/try/try.js';
import { internalError, usage } from '../core/report/errors.js';
import { safeJson, safeText } from '../core/text/escapes.js';
import { renderBailOut, renderErrors } from '../output/errors.js';
import { PROGRAM_USAGE, USAGE } from '../output/usage.js';
import { commandNamed, readArguments } from '../steps/opening/args.js';
import type { CommandName } from '../steps/opening/args.js';
import { environmentRefusal, gitNow } from '../steps/opening/environment.js';
import type { Answer, Command, CommandContext, Result } from '../steps/running/command.js';
import { providerOf } from '../steps/running/provider.js';
import type { RunningTools } from '../steps/running/running-tools.js';
import type { Keys } from './keys.js';

export type Doors = Omit<RunningTools, 'env' | 'hide' | 'addKeys' | 'hideKeysOf'>;

// What a run takes from its caller, the program or a test: everything outside the run.
export interface Given extends Omit<CommandContext, 'json' | 'tools'> {
  doors: Doors;
  keys: Keys;
}

const COMMANDS: Record<CommandName, Command> = { init, prime, check, explain, try: tryRule, docs, doctor, guard };

export function toolsOf(doors: Doors, keys: Keys): RunningTools {
  const tools: RunningTools = {
    ...doors,
    get env() {
      return keys.env;
    },
    hide: keys.hide,
    addKeys: keys.add,
    hideKeysOf: (config) => void providerOf(tools, config, keys.env),
  };
  return tools;
}

export async function run(argv: string[], given: Given, checking: Command = check): Promise<Result> {
  const { hide, hiddenJson } = given.keys;
  const json = argv.includes('--json');
  const answer = await answerTo(argv, given, { ...COMMANDS, check: checking });
  const command = commandNamed(argv);
  const tap = !json && command === 'check' && argv.includes('--tap');
  const { stdout, ...ended } = 'errors' in answer ? ofErrors(answer, { json, hide, command, tap }) : answer;
  return { ...ended, stdout: json ? safeJson(hiddenJson(stdout)) : safeText(stdout) };
}

type ErrorsPrinting = Parameters<typeof renderErrors>[1] & { tap: boolean };

// The errors that the watches of a run end it with, which the command can meet first.
const LIMITS = ['memory-too-large', 'step-too-slow'];

function ofErrors({ errors, calls = 0 }: Exclude<Answer, Result>, { tap, ...printing }: ErrorsPrinting): Result {
  const stdout = tap ? renderBailOut(errors, printing.hide) : renderErrors(errors, { ...printing, calls });
  return errors.some((error) => LIMITS.includes(error.code)) ? { code: 2, stdout, limit: true } : { code: 2, stdout };
}

function printedAtOnce(argv: string[], version: () => string): string | null {
  if (argv.length === 1 && argv[0] === '--version') return version() + '\n';
  if (argv.length === 1 && argv[0] === '--help') return PROGRAM_USAGE;
  const command = commandNamed(argv);
  return argv.length === 2 && argv[1] === '--help' && command !== null ? USAGE[command] : null;
}

async function answerTo(argv: string[], { doors, keys, ...context }: Given, commands: typeof COMMANDS): Promise<Answer> {
  try {
    const printed = printedAtOnce(argv, context.version);
    if (printed !== null) return { code: 0, stdout: printed };
    const read = readArguments(argv);
    if ('problem' in read) return { errors: usage(read.problem).errors };
    const { command } = read.arguments;
    if (command !== 'docs' && command !== 'doctor') {
      const refused = environmentRefusal(context.runtime, () => gitNow(doors.git, context.cwd));
      if (refused !== null) return { errors: [refused] };
    }
    return await commands[command](read.arguments, { ...context, json: argv.includes('--json'), tools: toolsOf(doors, keys) });
  } catch (error) {
    return { errors: [internalError(error)] };
  }
}
