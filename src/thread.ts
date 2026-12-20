import { Git } from './adapters/git/git.js';
import { StepRecord } from './adapters/machine/step-record.js';
import { Lifetime } from './adapters/processes/lifetime.js';

export const record = new StepRecord();
export const lifetime = new Lifetime(process.env);
export const git = new Git(process.env, record, lifetime);

process.on('exit', () => lifetime.endAll());
