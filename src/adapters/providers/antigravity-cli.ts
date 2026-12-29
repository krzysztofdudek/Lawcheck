import type { Hide } from '../../core/review/masking.js';
import { placeOfSetting } from '../../core/report/next-steps.js';
import type { SettingPlaces } from '../../core/report/next-steps.js';
import type { Asked, Provider } from '../../core/review/provider.js';
import type { ReviewerConfig } from '../../core/settings/settings.js';
import type { Env } from '../processes/find-program.js';
import { programFailure } from './program-answer.js';
import type { Ended } from './program-answer.js';
import { programProvider } from './program.js';
import type { OfRun, Prepared } from './program.js';

export const AGENT = 'lawcheck-review';
export const AGENT_FILE = `.agents/agents/${AGENT}.md`;
export const AGENT_TEXT = `---
name: ${AGENT}
description: Judges one Lawcheck review and has no tools.
tools: []
excludeDefaultComponents: true
inheritMcp: false
inheritCustomizations: false
---
Answer the message with the JSON it asks for and nothing else.
`;
export const SETTINGS_FILE = 'settings.json';
const DENIED = ['read_file', 'write_file', 'command', 'read_url', 'execute_url', 'mcp'].map((action) => `${action}(*)`);
export const SETTINGS_TEXT = `${JSON.stringify({ toolPermission: 'strict', permissions: { deny: DENIED } })}\n`;
// The version the safety gate (tests/live/antigravity.ts) ran on; an agy of 1.2.16 still tried a command with tools: [] (antigravity-cli issue 1015).
export const NEEDED_VERSION = '1.6.5';
const ISSUES = 'https://github.com/krzysztofdudek/Lawcheck/issues';
const SHOWN_NAME = 100;

export function antigravityArguments(model: string | null, aside: string): string[] {
  return [
    '--agent',
    AGENT,
    '--settings',
    `${aside}/${SETTINGS_FILE}`,
    '--disable-slash-commands',
    '--no-server',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    ...(model === null ? [] : ['--model', model]),
  ];
}

export function antigravityInput(prompt: string): string {
  return `${JSON.stringify({ event: 'user', message: { content: prompt } })}\n`;
}

function fieldsOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

function eventOf(line: string): Record<string, unknown> | null {
  try {
    return fieldsOf(JSON.parse(line));
  } catch {
    // The caller says what a line that is no JSON means.
    return null;
  }
}

// The step types a review without a tool makes. agy 1.6.5 reports a call of finish or of ask_question as a type of its own with no tool
// name, so a type that is not listed here is refused, whatever it is.
const HARMLESS_STEPS: unknown[] = ['user_input', 'agent_response', 'error_message'];

function shown(text: unknown, hide: Hide): string {
  return typeof text === 'string' && text !== '' ? [...hide(text)].slice(0, SHOWN_NAME).join('') : 'with no name';
}

const EVENTS: unknown[] = ['init', 'step_update', 'result'];

// What the line shows that a review never needs, or null for a harmless one.
function refusedLine(line: string, hide: Hide): string | null {
  if (line.trim() === '') return null;
  const event = eventOf(line);
  if (event === null) return 'printed a line that cannot be read';
  if (!EVENTS.includes(event['event'])) return `reported an event of the type ${shown(event['event'], hide)}`;
  if (event['event'] !== 'step_update') return null;
  const step = fieldsOf(event['step_update']);
  if (step !== null && (step['tool_name'] !== undefined || step['tool_info'] !== undefined)) return `started the tool ${shown(step['tool_name'], hide)}`;
  const type = step?.['step_type'];
  return HARMLESS_STEPS.includes(type) ? null : `reported a step of the type ${shown(type, hide)}`;
}

function tripped(did: string, from: SettingPlaces | undefined): Asked {
  const { ask, name } = placeOfSetting('provider', from);
  return {
    failure: `agy ${did}, which a review never needs, so its answer is not used`,
    resend: false,
    fix: `${ask === '' ? 'ask the user to ' : ask}change ${name} to another reviewer, and report this at ${ISSUES}`,
  };
}

export function antigravityWatch(hide: Hide, from?: SettingPlaces): (line: string) => Asked | null {
  return (line) => {
    const did = refusedLine(line, hide);
    return did === null ? null : tripped(did, from);
  };
}

function notAnswered(ended: Ended, said: string | null, hide: Hide, from: SettingPlaces | undefined): Asked {
  const first = said ?? (ended.code === 0 ? 'agy ended without an answer' : null);
  const asked = programFailure('agy', ended, hide, { first, from });
  if ('failure' in asked && /authentication|not signed in/i.test(`${asked.failure} ${ended.stderr}`)) return { ...asked, fix: 'ask the user to run agy login' };
  return asked;
}

export function antigravityRead(hide: Hide, from?: SettingPlaces): (ended: Ended) => Asked {
  const watch = antigravityWatch(hide, from);
  return (ended) => {
    let result: Record<string, unknown> | null = null;
    for (const line of ended.stdout.split('\n')) {
      const stopped = watch(line);
      if (stopped !== null) return stopped;
      const event = eventOf(line);
      if (event?.['event'] === 'result') result = fieldsOf(event['result']);
    }
    const response = result?.['response'];
    if (ended.code === 0 && result?.['status'] === 'SUCCESS' && typeof response === 'string') return { answer: response };
    const error = result?.['error'];
    return notAnswered(ended, typeof error === 'string' && error !== '' ? error : null, hide, from);
  };
}

function newerThan(version: number[], needed: number[]): boolean {
  const at = needed.findIndex((part, index) => version[index] !== part);
  return at < 0 || (version[at] ?? 0) > (needed[at] ?? 0);
}

// Only a line that holds a version and nothing else counts, so a number in a notice beside it is never read as the program's own.
const VERSION_LINE = /^(?:agy )?v?(\d+\.\d+\.\d+)$/;

export function antigravityVersion(printed: string): Prepared {
  const fix = 'ask the user to run agy update';
  const [version, ...others] = printed.split('\n').flatMap((line) => VERSION_LINE.exec(line.trim())?.[1] ?? []);
  if (version === undefined || others.length > 0) return { failure: 'agy --version does not say which version it is', resend: false, fix };
  if (newerThan(version.split('.').map(Number), NEEDED_VERSION.split('.').map(Number))) return { args: [] };
  return { failure: `antigravity-cli needs agy ${NEEDED_VERSION} or later, and this is ${version}`, resend: false, fix };
}

export function antigravityCli(config: ReviewerConfig, env: Env, run: OfRun): Provider {
  return programProvider(
    {
      name: 'agy',
      args: (aside) => antigravityArguments(config.model, aside!),
      input: antigravityInput,
      read: antigravityRead(run.hide, config.from),
      watch: antigravityWatch(run.hide, config.from),
      aside: { [SETTINGS_FILE]: SETTINGS_TEXT },
      workFiles: { [AGENT_FILE]: AGENT_TEXT },
      prepare: async (list) => {
        const printed = await list(['--version']);
        if ('failure' in printed) return { failure: `agy could not say its version: ${printed.failure}`, resend: false, fix: 'run agy --version and fix what it says' };
        return antigravityVersion(printed.answer);
      },
    },
    { ...run, env, timeoutSeconds: config.timeout, from: config.from },
  );
}
