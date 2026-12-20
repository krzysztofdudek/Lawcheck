import { join } from 'node:path';
import { isReadThroughLink, isSeen } from '../../adapters/disk/places.js';
import { fileNow, readWhole } from '../../adapters/disk/read-file.js';
import { ConfigTooLarge, readSettings } from '../../adapters/disk/settings-files.js';
import type { Git } from '../../adapters/git/git.js';
import { Stop } from '../../core/report/errors.js';
import { CONFIG_BYTES } from '../../core/report/limits.js';
import { CONFIG, LOCAL_CONFIG } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { runnerOf } from '../../core/settings/runners.js';
import type { ReviewerConfig, SettingProblem, Sources } from '../../core/settings/settings.js';
import { decode } from '../../core/text/lines.js';
import { count, mib } from '../../core/text/numbers.js';
import type { RunTools } from './run-tools.js';
import { throughLink } from './work-law.js';

export interface Configured {
  config: ReviewerConfig;
  from: Sources;
}

// The text of config.yaml in another commit, for a law judged by --law-from; said ends each message about that text.
export interface Committed {
  text: string | null;
  said: string;
}

function isTracked(git: Git, root: string, file: string): boolean {
  return git.run(root, ['ls-files', '--error-unmatch', '--', file]).status === 0;
}

function trackedLocalConfig(): ErrorItem {
  const message = `git tracks ${LOCAL_CONFIG}, and Lawcheck reads that file only as the settings of one machine`;
  const next = `ask the user to take it out of git with git rm --cached ${LOCAL_CONFIG}, or to move its settings into ${CONFIG}, then run lawcheck check`;
  return { code: 'config-invalid', file: LOCAL_CONFIG, line: null, message, next };
}

function configTooLarge({ file, bytes }: ConfigTooLarge): ErrorItem {
  const message = `the file holds ${count(bytes)} bytes, more than the ${mib(CONFIG_BYTES)} the config may hold`;
  return { code: 'file-too-large', file, line: null, message, next: `ask the user to make ${file} smaller than ${mib(CONFIG_BYTES)}, then run lawcheck check` };
}

function problemError({ file, line, message }: SettingProblem, committed?: Committed): ErrorItem {
  const said = file === CONFIG && committed !== undefined ? committed.said : '';
  const error: ErrorItem = { code: 'config-invalid', file, line, message: `${message}${said}` };
  if (file === LOCAL_CONFIG) error.next = `ask the user to fix ${LOCAL_CONFIG}, then run lawcheck check`;
  if (file === null) error.next = `ask the user to set the variable as the message says or to unset it, then run lawcheck check`;
  return error;
}

function problemErrors(root: string, problems: SettingProblem[], committed?: Committed): ErrorItem[] {
  const onDiskHere = (file: string) => !(file === CONFIG && committed !== undefined);
  const files = [...new Set(problems.map(({ file }) => file))];
  const linked = files.find((file) => file !== null && onDiskHere(file) && isReadThroughLink(root, file));
  if (linked != null) return [{ code: 'config-invalid', file: linked, line: null, message: throughLink(linked) }];
  return problems.map((problem) => problemError(problem, committed));
}

export function configErrors(tools: RunTools, root: string, committed?: Committed): Configured | { errors: ErrorItem[] } {
  const { git, env, hideKeysOf } = tools;
  // A config.local.yaml in git would reach every checkout, and under --law-from a change could bring one that sets the reviewer over the law of the base.
  if (isSeen(join(root, LOCAL_CONFIG)) && isTracked(git, root, LOCAL_CONFIG)) return { errors: [trackedLocalConfig()] };
  let configured: ReturnType<typeof readSettings>;
  try {
    configured = readSettings(root, env, committed?.text);
  } catch (error) {
    if (!(error instanceof ConfigTooLarge)) throw error;
    return { errors: [configTooLarge(error)] };
  }
  if ('problems' in configured) return { errors: problemErrors(root, configured.problems, committed) };
  if (configured.config.provider !== null) hideKeysOf(configured.config);
  return configured;
}

// The text of config.yaml in the work tree, or null when it has none.
export function configText(root: string): string | null {
  return fileNow(join(root, CONFIG))?.toString('utf8') ?? null;
}

// The runner config.yaml names, read even where its other settings are wrong, or null where the file cannot be read.
export function runnerNamed(root: string): string | null {
  try {
    const bytes = readWhole(join(root, CONFIG), CONFIG);
    return bytes.length > CONFIG_BYTES ? null : runnerOf(decode(bytes));
  } catch {
    return null;
  }
}

export function loadConfigured(tools: RunTools, root: string, committed?: Committed): Configured {
  const read = configErrors(tools, root, committed);
  if ('errors' in read) throw new Stop(read.errors);
  return read;
}

export function reviewerInForce({ config, from }: Configured): string | null {
  if (config.provider === null) return null;
  const overridden = Object.values(from).some((source) => source !== CONFIG);
  const of = (key: keyof Sources): string => (overridden ? ` (${from[key]})` : '');
  const parts = [`reviewer ${config.provider}${of('provider')}`];
  if (config.model !== null) parts.push(`model ${config.model}${of('model')}`);
  const { timeout, temperature, maxChars: max_chars, parallel, maxCalls: max_calls } = config;
  const values = { timeout, temperature, max_chars, parallel, max_calls };
  for (const key of ['timeout', 'temperature', 'max_chars', 'parallel', 'max_calls'] as const) {
    if (from[key] !== undefined && from[key] !== CONFIG) parts.push(`${key} ${values[key]} (${from[key]})`);
  }
  return parts.join(', ');
}
