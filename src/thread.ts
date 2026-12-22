import { StepRecord } from './adapters/machine/step-record.js';
import { openDoors } from './adapters/open-doors.js';
import { Lifetime } from './adapters/processes/lifetime.js';
import { toolsOf } from './app/run.js';
import { safeText } from './core/text/escapes.js';
import { hide, keys } from './keys.js';

export const record = new StepRecord();
export const lifetime = new Lifetime(process.env);
const print = (lines: string) => process.stderr.write(safeText(hide(lines)) + '\n');

export const { git, doors } = openDoors({ env: process.env, record, lifetime, print });
export const tools = toolsOf(doors, keys);

process.on('exit', () => lifetime.endAll());
