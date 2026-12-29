import type { Hide } from '../../core/review/masking.js';
import type { Asked, Provider } from '../../core/review/provider.js';
import { findProgram } from '../processes/find-program.js';
import type { Env } from '../processes/find-program.js';
import type { Lifetime } from '../processes/lifetime.js';
import type { SettingPlaces } from '../../core/report/next-steps.js';
import { noAnswerInTime, programFailure } from './program-answer.js';
import type { Ended } from './program-answer.js';
import { callProgram } from './program-call.js';
import type { ProgramCall } from './program-call.js';
import { programEnv, signInKeys } from './program-environment.js';

export type Prepared = { args: string[] } | { failure: string; resend: false; fix: string };

export interface OfRun {
  hide: Hide;
  lifetime: Lifetime;
}

export interface ProgramRun extends OfRun {
  env: Env;
  timeoutSeconds: number;
  from?: SettingPlaces;
}

export interface Program {
  name: string;
  args: (aside: string | null, extra: string[]) => string[];
  read: (ended: Ended) => Asked;
  aside?: Record<string, string>;
  workFiles?: Record<string, string>;
  input?: (prompt: string) => string;
  watch?: (line: string) => Asked | null;
  find?: (env: Env) => string | null;
  prepare?: (list: (args: string[]) => Promise<Asked>) => Promise<Prepared>;
}

class Calls {
  private readonly env: Env;
  private prepared: Promise<Prepared> | null = null;

  constructor(
    private readonly program: Program,
    private readonly run: ProgramRun,
  ) {
    this.env = programEnv(run.env, program.name);
  }

  async ask(binary: string, prompt: string, seconds: number): Promise<Asked> {
    const { program } = this;
    const { lifetime, timeoutSeconds, from } = this.run;
    lifetime.startListing();
    const deadline = Date.now() + Math.min(timeoutSeconds, seconds) * 1000;
    type Own = Pick<ProgramCall, 'args' | 'prompt' | 'read' | 'watch'>;
    const call = ({ args, prompt: text, read, watch }: Own): Promise<Asked> => {
      const limitMs = deadline - Date.now();
      const { name, aside: files, workFiles } = program;
      const one = { name, binary, args, files, workFiles, prompt: text, env: this.env, read, watch };
      return callProgram({ ...one, limitMs, timeoutSeconds, from }, lifetime);
    };
    const list = (args: string[]) => call({ args: () => args, prompt: '', read: this.readList });
    if (program.prepare !== undefined) this.prepared ??= program.prepare(list);
    const done = (await this.prepared) ?? { args: [] };
    if ('failure' in done) return done;
    if (deadline <= Date.now()) return noAnswerInTime(program.name, timeoutSeconds, from);
    const text = program.input?.(prompt) ?? prompt;
    return call({ args: (aside) => program.args(aside, done.args), prompt: text, read: program.read, watch: program.watch });
  }

  private readonly readList = (ended: Ended): Asked => {
    if (ended.code === 0) return { answer: ended.stdout };
    const { name } = this.program;
    return { ...programFailure(name, ended, this.run.hide), fix: `run ${name} mcp list --json and fix what it says` };
  };
}

export function programProvider(program: Program, run: ProgramRun): Provider {
  const { env, timeoutSeconds } = run;
  const find = program.find ?? ((e: Env) => findProgram(program.name, e));
  const missing = `the program ${program.name} is not on PATH`;
  const fix = `install ${program.name}, or put the folder that holds it on PATH`;
  const calls = new Calls(program, run);
  let binary: string | null = null;
  return {
    keys: signInKeys(env, program.name),
    ready() {
      binary = find(env);
      return binary === null ? missing : null;
    },
    fix: () => fix,
    async ask(prompt, seconds) {
      const found = binary ?? find(env);
      if (found === null) return { failure: missing, resend: false, fix };
      return calls.ask(found, prompt, seconds ?? timeoutSeconds);
    },
  };
}
