import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAW } from './helpers.ts';
import { example } from '../harness/examples.ts';
import { PLUGIN } from './plugin-bench.ts';

export const BROKEN_LAW = LAW.replace('status: advisory', 'statuss: advisory');

export const NO_ROOT = 'The Lawcheck plugin is on, and this directory has no law (.lawcheck/law.yaml here or above).\nWrite no law the user did not ask for. When the user asks for a law, or for Lawcheck to be set up, start the plugin\'s skill /lawcheck:setup.';

export const NO_REVIEWER = "Lawcheck: this repository has a reviewer rule, and .lawcheck/config.yaml sets no reviewer, so a plain lawcheck check and CI fail on every file a reviewer rule judges. Setting reviewer.provider and reviewer.model there is the user's decision; lawcheck docs providers lists the choices.";

// The message for the user in the text for the agent, for an agent whose hooks have no field for one.
export const toldByAgent = (primer: string): string => `${primer}\n\nLawcheck: in your first answer, tell the user this message, word for word:\n\n${NO_REVIEWER}`;

export const TEST17_CHECK = example('check-law-invalid');

export const started = (text: string) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });

export const SKILL = join(PLUGIN, 'skills', 'setup');

export const SKILL_TEXT = (path: string): string => readFileSync(join(SKILL, path), 'utf8');
