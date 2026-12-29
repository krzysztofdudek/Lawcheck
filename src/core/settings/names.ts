import { nearPart } from '../text/near.js';
import { CONFIG, LOCAL_CONFIG } from '../report/paths.js';
import { SETTING_NAMES } from '../report/next-steps.js';
import { variableSuffix } from './read-config.js';
import type { NamedEntries } from './read-config.js';
import { reviewerSettings } from './reviewer.js';
import { REVIEWER_KEYS, REVIEWER_VARIABLES } from './settings.js';
import type { NameVariables, ProviderName, ReviewerConfig, SettingProblem, Sources } from './settings.js';
import { stringOf } from './values.js';
import type { Entries, Entry } from './values.js';

// The providers that send a request to an address, and of them those that send a key, each with the variable its service documents.
const HTTP_PROVIDERS = ['anthropic', 'openai', 'google', 'openai-compatible', 'ollama'];
const OWN_KEYS: Partial<Record<ProviderName, string | null>> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  google: 'GOOGLE_API_KEY',
  'openai-compatible': null,
};

export interface NamedLayers {
  // `reviewers` of config.yaml and of config.local.yaml.
  config: Map<string, NamedEntries>;
  local: Map<string, NamedEntries>;
  // What stands over every name: the single `reviewer` of config.local.yaml, then the variables.
  over: Entries[];
  maxCalls: Entry | null;
  fallback: Entry | null;
  env: Record<string, string | undefined>;
  // Under --law-from, a name that the base does not have yet stays in this machine's file.
  isLenient: boolean;
  layered: (layers: Entries[]) => Entries;
}

export type NamedSettled = { named: Map<string, ReviewerConfig>; fallback: ReviewerConfig } | null;

function setValue(env: NamedLayers['env'], name: string): string | null {
  const value = env[name];
  return value === undefined || value === '' ? null : value;
}

// A problem of a value that stands over every name is found once for each name, and is told once.
function addOnce(problems: SettingProblem[], found: SettingProblem[]): void {
  for (const problem of found) {
    const isThere = problems.some((one) => one.file === problem.file && one.line === problem.line && one.message === problem.message);
    if (!isThere) problems.push(problem);
  }
}

function problemAt(problems: SettingProblem[], entry: Pick<Entry, 'file' | 'line'>, message: string): void {
  problems.push({ file: entry.file, line: entry.line, message });
}

function unknownLocalNames({ config, local, isLenient }: NamedLayers, problems: SettingProblem[]): void {
  if (isLenient) return;
  for (const [name, { line }] of local) {
    if (config.has(name)) continue;
    const rest = `has no such name, and one machine adds none, since the law holds on every machine${nearPart(name, [...config.keys()])}`;
    problems.push({ file: LOCAL_CONFIG, line, message: `${LOCAL_CONFIG} changes the reviewer '${name}', and ${CONFIG} ${rest}` });
  }
}

// One model for several providers would be a model of another service for some of them.
function oneModelForAll(layers: NamedLayers, below: Map<string, Entries>, problems: SettingProblem[]): void {
  const found = (key: 'model' | 'provider') => [...layers.over].reverse().map((layer) => layer.get(key)).find((entry) => entry !== undefined);
  const model = found('model');
  if (model === undefined || found('provider') !== undefined) return;
  const providers = [...below].map(([name, entries]) => ({ name, provider: stringOf(entries.get('provider')?.value ?? null) }));
  const first = providers[0];
  const other = providers.find(({ provider }) => provider !== first?.provider);
  if (first === undefined || other === undefined) return;
  const way = model.file === null ? REVIEWER_VARIABLES.provider : 'reviewer.provider';
  const who = `${first.name} and ${other.name}`;
  problemAt(problems, model, `${model.name} gives one model, and the reviewers ${who} have different providers; ask the user to set ${way} too`);
}

function settingNames(name: string, entries: Entries): Partial<Record<string, string>> {
  const names: Partial<Record<string, string>> = {};
  for (const key of REVIEWER_KEYS) names[key] = entries.get(key)?.name ?? (key === 'max_calls' ? 'max_calls' : `reviewers.${name}.${key}`);
  return names;
}

interface Built {
  problems: SettingProblem[];
  shared: Entry | null;
}

function settledName(name: string, line: number, entries: Entries, { problems, shared }: Built): ReviewerConfig | null {
  const merged = new Map(entries);
  merged.delete('max_calls');
  if (shared !== null) merged.set('max_calls', shared);
  if (!merged.has('provider')) {
    problems.push({ file: CONFIG, line, message: `the reviewer '${name}' has no provider; ask the user to set reviewers.${name}.provider` });
    return null;
  }
  const found: SettingProblem[] = [];
  const settled = reviewerSettings(merged, found, name);
  if ('problems' in settled) {
    addOnce(problems, settled.problems);
    return null;
  }
  const from: Sources = { ...settled.from, [SETTING_NAMES]: settingNames(name, merged) };
  return { ...settled.config, name, from };
}

// The one plain address can serve the names without one of their own only while they call one service.
function plainAddressServes(all: ReviewerConfig[], env: NamedLayers['env'], problems: SettingProblem[]): boolean {
  const hasNone = ({ name = '' }: ReviewerConfig) => setValue(env, endpointNameOf(name)) === null;
  const without = all.filter((one) => HTTP_PROVIDERS.includes(one.provider ?? '') && hasNone(one));
  const first = without[0];
  const other = without.find(({ provider }) => provider !== first?.provider);
  if (first === undefined || other === undefined) return true;
  if (setValue(env, 'LAWCHECK_REVIEWER_ENDPOINT') !== null) {
    const who = `${first.name} (${first.provider}) and ${other.name} (${other.provider})`;
    const ways = `${endpointNameOf(first.name ?? '')} or ${endpointNameOf(other.name ?? '')}`;
    const message = `LAWCHECK_REVIEWER_ENDPOINT gives one address, and ${who} call different services; set ${ways} instead`;
    problems.push({ file: null, line: null, message });
  }
  return false;
}

function endpointNameOf(name: string): string {
  return `LAWCHECK_REVIEWER_ENDPOINT_${variableSuffix(name)}`;
}

function keyNameOf(name: string): string {
  return `LAWCHECK_REVIEWER_KEY_${variableSuffix(name)}`;
}

// The service and address a name calls, when the plain key would be sent there; null when it takes no plain key.
function plainKeyGoesTo(config: ReviewerConfig, endpoint: string, env: NamedLayers['env']): string | null {
  const { provider, name = '' } = config;
  if (provider === null) return null;
  const own = OWN_KEYS[provider];
  if (own === undefined || setValue(env, keyNameOf(name)) !== null) return null;
  const address = setValue(env, endpoint);
  if (address === null && own !== null && setValue(env, own) !== null) return null;
  return JSON.stringify([provider, address]);
}

// The key of one service never reaches another's address: the plain key goes to the names that would get it only while they call one service at one address.
function routes(all: ReviewerConfig[], env: NamedLayers['env'], problems: SettingProblem[]): void {
  const hasPlainAddress = plainAddressServes(all, env, problems);
  const endpoints = new Map(all.map((config) => {
    const own = endpointNameOf(config.name ?? '');
    const usesPlain = setValue(env, own) === null && hasPlainAddress;
    return [config, usesPlain ? 'LAWCHECK_REVIEWER_ENDPOINT' : own];
  }));
  const goes = new Map(all.map((config) => [config, plainKeyGoesTo(config, endpoints.get(config) ?? '', env)]));
  const isOnePlace = new Set([...goes.values()].filter((place) => place !== null)).size <= 1;
  for (const config of all) {
    const own = keyNameOf(config.name ?? '');
    const isOwn = setValue(env, own) !== null;
    const key = isOwn ? own : isOnePlace ? 'LAWCHECK_REVIEWER_KEY' : null;
    const variables: NameVariables = { endpoint: endpoints.get(config) ?? own, key, keyName: key ?? own };
    config.variables = variables;
  }
}

function fallbackName(layers: NamedLayers, problems: SettingProblem[]): string | null {
  const names = [...layers.config.keys()];
  const { fallback } = layers;
  if (fallback === null) {
    if (names.length === 1) return names[0] ?? null;
    const message = `'default_reviewer' is required with two or more reviewers, since the order of a file does not decide who judges; ask the user to name one of ${names.join(', ')}`;
    problems.push({ file: CONFIG, line: layers.config.values().next().value?.line ?? 1, message });
    return null;
  }
  const name = stringOf(fallback.value);
  if (name !== null && layers.config.has(name)) return name;
  problemAt(problems, fallback, `default_reviewer takes one of ${names.join(', ')}${name === null ? '' : `, not '${name}'${nearPart(name, names)}`}`);
  return null;
}

export function namedSettings(layers: NamedLayers, problems: SettingProblem[]): NamedSettled {
  const { config, local, over, env, layered } = layers;
  unknownLocalNames(layers, problems);
  const below = new Map([...config].map(([name, { entries }]) => [name, layered([entries, local.get(name)?.entries ?? new Map()])]));
  oneModelForAll(layers, below, problems);
  // The limit is one for all names, and the highest place that gives it wins.
  const shared = [...over].reverse().map((layer) => layer.get('max_calls')).find((entry) => entry !== undefined) ?? layers.maxCalls;
  const built = { problems, shared };
  const named = new Map<string, ReviewerConfig>();
  for (const [name, entries] of below) {
    const one = settledName(name, config.get(name)?.line ?? 1, layered([entries, ...over]), built);
    if (one !== null) named.set(name, one);
  }
  const fallback = fallbackName(layers, problems);
  if (problems.length > 0) return null;
  routes([...named.values()], env, problems);
  const chosen = fallback === null ? undefined : named.get(fallback);
  return chosen === undefined || problems.length > 0 ? null : { named, fallback: chosen };
}
