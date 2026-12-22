import { StepRecord } from '../../dist/adapters/machine/step-record.js';
import { openDoors } from '../../dist/adapters/open-doors.js';
import { version } from '../../dist/adapters/own-files/package.js';
import { findProgram } from '../../dist/adapters/processes/find-program.js';
import { Lifetime } from '../../dist/adapters/processes/lifetime.js';
import { Keys } from '../../dist/app/keys.js';
import { run } from '../../dist/app/run.js';
import type { Doors } from '../../dist/app/run.js';
import { runtimeNow } from '../../dist/runtime.js';

export interface Inside {
  code: number;
  stdout: string;
  printed: string[];
}

// One command run inside the process of the test, with the real doors but for those the test hands in.
export async function inside(cwd: string, argv: string[], env: NodeJS.ProcessEnv, own: Partial<Doors> | ((doors: Doors) => Partial<Doors>) = {}): Promise<Inside> {
  const keys = new Keys(env);
  const lifetime = new Lifetime(env);
  const printed: string[] = [];
  const { doors } = openDoors({ env, record: new StepRecord(), lifetime, print: (lines) => void printed.push(keys.hide(lines)) });
  try {
    const given = typeof own === 'function' ? own(doors) : own;
    const result = await run(argv, { cwd, doors: { ...doors, ...given }, keys, runtime: runtimeNow(), version, programAt: (name) => findProgram(name, env) });
    return { ...result, printed };
  } finally {
    lifetime.endAll();
  }
}
