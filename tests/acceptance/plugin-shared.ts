import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAW } from './helpers.ts';
import { example } from '../harness/examples.ts';
import { PLUGIN } from './plugin-bench.ts';

export const BROKEN_LAW = LAW.replace('status: advisory', 'statuss: advisory');

export const NO_ROOT = 'The Lawcheck plugin is on, and this directory has no law (.lawcheck/law.yaml here or above).\nWrite no law the user did not ask for. When the user asks for a law, or for Lawcheck to be set up, start the plugin\'s skill /lawcheck:setup.';

export const D_OUTPUT = [
  'lawcheck: FAIL  1 error, 1 warning in 1 named file, 1 waiver',
  '',
  'src/core/discount.ts:2  error[no-console]  writes to the terminal with console.log',
  '  why:  Only the command layer writes to the terminal.',
  'src/core/discount.ts:3  warning[no-todo]  TODO without an issue number',
  '  why:  A TODO without an issue number gets forgotten.',
  '',
  'next: fix src/core/discount.ts:2',
].join('\n');

export const TEST17_CHECK = example('check-law-invalid');

export const editHeader = (rel: string, cmd = 'lawcheck') => `Lawcheck: after this edit, ${rel} breaks the law of this repository. ${cmd} check ./${rel} printed:`;

export const editErrorHeader = (rel: string, cmd = 'lawcheck') => `Lawcheck: after this edit, ${cmd} check ./${rel} could not check the file. It printed:`;

export const stopHeader = (cmd = 'lawcheck') =>
  `Lawcheck: the files that changed in this turn break the law of this repository. Fix the code, then finish; if a fix needs the user's word, tell the user what blocks you and finish. ${cmd} check on those files printed:`;

export const stopErrorHeader = (cmd = 'lawcheck') =>
  `Lawcheck: the check at the end of the turn stopped with an error, and the turn changed files under .lawcheck/. Fix what the error names, then finish; if that needs the user's word, tell the user and finish. ${cmd} check on those files printed:`;

export const released = (cmd = 'lawcheck') => ({ systemMessage: `Lawcheck: the turn ended while the check of its files still fails. ${cmd} check shows why.` });

export const D_WAIVER = 'Lawcheck: in this turn the agent added 1 waiver (no-console at src/core/discount.ts:4). Read them before you accept the turn.';

export const withD = (output: { systemMessage: string }) => ({ systemMessage: `${output.systemMessage}\n${D_WAIVER}` });

export const handBack = (text: string) => ({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: text } });

export const started = (text: string) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });

export const SKILL = join(PLUGIN, 'skills', 'setup');

export const SKILL_TEXT = (path: string): string => readFileSync(join(SKILL, path), 'utf8');

export const blocked = (text: string) => ({ decision: 'block', reason: text });
