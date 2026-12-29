import { thenCheck } from '../../core/report/next-steps.js';
import { join } from 'node:path';
import { ConfigTooLarge } from '../../core/doors/disk.js';
import type { DiskDoor } from '../../core/doors/disk.js';
import type { Law } from '../../core/law/law.js';
import { errorItem, lawInvalid, Stop } from '../../core/report/errors.js';
import { nearPart } from '../../core/text/near.js';
import { CONFIG_BYTES } from '../../core/report/limits.js';
import { CONFIG, LOCAL_CONFIG } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { runnerOf } from '../../core/settings/runners.js';
import type { ReviewerConfig, SettingProblem, Sources } from '../../core/settings/settings.js';
import { decode } from '../../core/text/lines.js';
import { count, mib, plural } from '../../core/text/numbers.js';
import type { RunTools } from './run-tools.js';
import { throughLink } from './work-law.js';

export interface Configured {
  config: ReviewerConfig;
  from: Sources;
  named: Map<string, ReviewerConfig> | null;
  // base of config.yaml, which stands after --base, LAWCHECK_BASE and the CI service.
  baseSetting: string | null;
  memory: number | null;
}

// The text of config.yaml in another commit, for a law judged by --law-from; said ends each message about that text.
export interface Committed {
  text: string | null;
  said: string;
}

function trackedLocalConfig(): ErrorItem {
  const message = `git tracks ${LOCAL_CONFIG}, and Lawcheck reads that file only as the settings of one machine`;
  const next = thenCheck(`ask the user to take it out of git with git rm --cached ${LOCAL_CONFIG}, or to move its settings into ${CONFIG}`);
  return errorItem('config-invalid', message, { file: LOCAL_CONFIG, next });
}

function configTooLarge({ file, bytes }: ConfigTooLarge): ErrorItem {
  const message = `the file holds ${count(bytes)} bytes, more than the ${mib(CONFIG_BYTES)} the config may hold`;
  return errorItem('file-too-large', message, { file, next: thenCheck(`ask the user to make ${file} smaller than ${mib(CONFIG_BYTES)}`) });
}

function problemError({ file, line, message, next: own }: SettingProblem, committed?: Committed): ErrorItem {
  const said = file === CONFIG && committed !== undefined ? committed.said : '';
  const next = own !== undefined ? own : file === LOCAL_CONFIG ? `ask the user to fix ${LOCAL_CONFIG}` : file === null ? 'ask the user to set the variable as the message says or to unset it' : null;
  return errorItem('config-invalid', `${message}${said}`, { file, line, next: next === null ? null : thenCheck(next) });
}

function problemErrors(disk: DiskDoor, root: string, problems: SettingProblem[], committed?: Committed): ErrorItem[] {
  const onDiskHere = (file: string) => !(file === CONFIG && committed !== undefined);
  const files = [...new Set(problems.map(({ file }) => file))];
  const linked = files.find((file) => file !== null && onDiskHere(file) && disk.isReadThroughLink(root, file));
  if (linked != null) return [errorItem('config-invalid', throughLink(linked), { file: linked })];
  return problems.map((problem) => problemError(problem, committed));
}

export function configErrors(tools: RunTools, root: string, committed?: Committed): Configured | { errors: ErrorItem[] } {
  const { git, disk, env, hideKeysOf } = tools;
  // A config.local.yaml in git would reach every checkout, and under --law-from a change could bring one that sets the reviewer over the law of the base.
  if (disk.isSeen(join(root, LOCAL_CONFIG)) && git.isTracked(root, LOCAL_CONFIG)) return { errors: [trackedLocalConfig()] };
  let configured: ReturnType<DiskDoor['readSettings']>;
  try {
    configured = disk.readSettings(root, env, committed?.text);
  } catch (error) {
    if (!(error instanceof ConfigTooLarge)) throw error;
    return { errors: [configTooLarge(error)] };
  }
  if ('problems' in configured) return { errors: problemErrors(disk, root, configured.problems, committed) };
  const { from, named, base, memory } = configured;
  tools.record.mayHold(memory);
  // A reviewer with a name already holds its places, and stays the very object of `named`, by which the calls are grouped.
  const config = named === null ? { ...configured.config, from } : configured.config;
  for (const one of named?.values() ?? [config]) if (one.provider !== null) hideKeysOf(one);
  return { config, from, named, baseSetting: base, memory };
}

// A rule names a reviewer that the config of the same law holds. said names that law where it is not the one of the work tree.
export function reviewerNameErrors(law: Law, { named }: Pick<Configured, 'named'>, scripts: Set<string>, said = ''): ErrorItem[] {
  const names = [...(named?.keys() ?? [])];
  return [...law.rules.values()].flatMap(({ id, reviewer }) => {
    if (reviewer === null || scripts.has(id) || names.includes(reviewer.name)) return [];
    const has = named === null ? `${CONFIG} names no reviewers` : `${CONFIG} has no such name${nearPart(reviewer.name, names)}`;
    const message = `the rule '${id}' names the reviewer '${reviewer.name}', and ${has}${said}`;
    const next = thenCheck(`ask the user to name the reviewer under reviewers in ${CONFIG}, or to correct the rule`);
    return [{ ...lawInvalid(reviewer.line, message), next }];
  });
}

export function configText(disk: DiskDoor, root: string): string | null {
  return disk.fileNow(join(root, CONFIG))?.toString('utf8') ?? null;
}

export function runnerNamed(disk: DiskDoor, root: string): string | null {
  try {
    const bytes = disk.readWhole(join(root, CONFIG), CONFIG);
    return bytes.length > CONFIG_BYTES ? null : runnerOf(decode(bytes));
  } catch {
    // Only prime asks, and it starts a session and ends nothing; check names what is wrong with the config.
    return null;
  }
}

export function loadConfigured(tools: RunTools, root: string, committed?: Committed): Configured {
  const read = configErrors(tools, root, committed);
  if ('errors' in read) throw new Stop(read.errors);
  return read;
}

type InForce = Pick<Configured, 'config' | 'from' | 'named'>;

function isOverridden(from: Sources): boolean {
  return Object.values(from).some((source) => source !== CONFIG);
}

// Whether any value of any reviewer in force came from a variable or config.local.yaml.
export function overriddenBy({ from, named }: InForce): boolean {
  return [from, ...[...(named?.values() ?? [])].map((config) => config.from ?? {})].some(isOverridden);
}

const SETTINGS = ['timeout', 'temperature', 'max_chars', 'parallel', 'max_calls'] as const;

// The values of one reviewer beside the provider and the model, where another place than config.yaml set them.
function valuesSet(config: ReviewerConfig, from: Sources, keys: readonly (typeof SETTINGS)[number][]): string[] {
  const { timeout, temperature, maxChars: max_chars, parallel, maxCalls: max_calls } = config;
  const values = { timeout, temperature, max_chars, parallel, max_calls };
  return keys.flatMap((key) => (from[key] !== undefined && from[key] !== CONFIG ? [`${key} ${values[key]} (${from[key]})`] : []));
}

function placed(from: Sources, key: keyof Sources): string {
  return isOverridden(from) ? ` (${from[key]})` : '';
}

// The reviewer that judges one rule, in words: the line `judged by:` of explain.
export function reviewerInForce(config: ReviewerConfig): string | null {
  if (config.provider === null) return null;
  const from = config.from ?? {};
  const who = config.name === undefined ? `reviewer ${config.provider}` : `reviewer ${config.name}: ${config.provider}`;
  const parts = [`${who}${placed(from, 'provider')}`];
  if (config.model !== null) parts.push(`model ${config.model}${placed(from, 'model')}`);
  return [...parts, ...valuesSet(config, from, SETTINGS)].join(', ');
}

// Every reviewer in force, for the config line of doctor. The shared limit stands once, at the end.
export function reviewersInForce({ config, named }: InForce): string | null {
  if (named === null) return reviewerInForce(config);
  const all = [...named.values()];
  const each = all.map((one) => {
    const from = one.from ?? {};
    const parts = [`${one.name} ${one.provider}${placed(from, 'provider')}`];
    if (one.model !== null) parts.push(`model ${one.model}${placed(from, 'model')}`);
    const set = valuesSet(one, from, SETTINGS.filter((key) => key !== 'max_calls'));
    return `${[...parts, ...set].join(', ')}${one === config ? ' (default)' : ''}`;
  });
  const limit = valuesSet(config, config.from ?? {}, ['max_calls']);
  return [`${plural(all.length, 'reviewer')}: ${each.join('; ')}`, ...limit].join(', ');
}
