import { LineCounter, Scalar } from 'yaml';
import { YamlNodes, parseUnique } from '../law/nodes.js';
import { CONFIG, LOCAL_CONFIG } from '../report/paths.js';
import { namedSettings } from './names.js';
import type { NamedEntries } from './read-config.js';
import { ConfigReader } from './read-config.js';
import { reviewerSettings } from './reviewer.js';
import { REVIEWER_KEYS, REVIEWER_VARIABLES } from './settings.js';
import type { ConfigProblem, ReviewerConfig, ReviewerSettled, SettingProblem, Settled, Settings } from './settings.js';
import type { Entries, Entry } from './values.js';

export type Variables = Record<string, string | undefined>;

export interface ConfigText {
  file: string;
  text: string | null;
}

// What one file of settings gives. A base or a memory of null is one the file leaves out, so the default holds or another place gives it.
interface Layer {
  entries: Entries;
  base: string | null;
  memory: number | null;
  reviewers: Map<string, NamedEntries> | null;
  fallback: Entry | null;
  maxCalls: Entry | null;
}

function entriesOf(file: string, text: string, problems: SettingProblem[]): Layer | null {
  const counter = new LineCounter();
  const { doc, errors } = parseUnique(text, counter);
  for (const { pos, message, whole } of errors) {
    problems.push({ file, line: counter.linePos(pos).line, message: whole === true ? message : `the config does not parse: ${message.split('\n')[0]}` });
  }
  if (errors.length > 0) return null;
  const reader = new ConfigReader(new YamlNodes(doc, counter), text, file);
  const entries = reader.read();
  problems.push(...reader.problems);
  const { base, memory, reviewers, fallback, maxCalls } = reader;
  return { entries, base, memory, reviewers, fallback, maxCalls };
}

function fromVariables(env: Variables): Entries {
  const entries: Entries = new Map();
  for (const key of REVIEWER_KEYS) {
    const name = REVIEWER_VARIABLES[key];
    const value = env[name];
    if (value === undefined || value === '') continue;
    const number = key !== 'provider' && key !== 'model' && /^-?(\d+\.?\d*|\.\d+)$/.test(value);
    entries.set(key, { value: new Scalar(number ? Number(value) : value), name, file: null, line: null, section: null });
  }
  return entries;
}

function layered(layers: Entries[]): Entries {
  const inForce: Entries = new Map();
  for (const layer of layers) {
    // A model and a temperature belong to the provider they were written for, so a place that names the provider does not take them from a place below it.
    if (layer.has('provider')) {
      inForce.delete('model');
      inForce.delete('temperature');
    }
    for (const [key, entry] of layer) inForce.set(key, entry);
  }
  return inForce;
}

type Read = { file: string; layer: Layer };

// A config with one `reviewer` has no name, so a machine's file can change none, and max_calls at its top has nothing to share.
// Under --law-from that config is another commit's, and the machine's limit still holds.
function singleSettings(local: Layer | undefined, layers: Entries[], problems: SettingProblem[], isLenient: boolean): ReviewerSettled {
  if (!isLenient && local !== undefined) {
    for (const [name, { line }] of local.reviewers ?? []) {
      problems.push({ file: LOCAL_CONFIG, line, message: `${LOCAL_CONFIG} changes the reviewer '${name}', and ${CONFIG} names no reviewers` });
    }
    if (local.maxCalls !== null) {
      problems.push({ file: LOCAL_CONFIG, line: local.maxCalls.line, message: `'max_calls' goes with 'reviewers', and ${CONFIG} has none; ask the user to set reviewer.max_calls` });
    }
  }
  const inForce = layered(layers);
  const limit = isLenient ? (local?.maxCalls ?? null) : null;
  // What this machine says of `reviewer.max_calls`, in its file or a variable, stands over its limit for all names.
  const isSaid = local?.entries.has('max_calls') === true || layers.at(-1)?.has('max_calls') === true;
  if (limit !== null && !isSaid) inForce.set('max_calls', limit);
  return reviewerSettings(inForce, problems);
}

type InForce = Pick<Settled, 'config' | 'from' | 'named'> | { problems: SettingProblem[] };

interface Asked {
  read: Read[];
  env: Variables;
  isLenient: boolean;
}

function reviewersOf({ read, env, isLenient }: Asked, problems: SettingProblem[]): InForce {
  const config = read.find(({ file }) => file === CONFIG)?.layer;
  const local = read.find(({ file }) => file === LOCAL_CONFIG)?.layer;
  const variables = fromVariables(env);
  if (config?.reviewers == null) {
    const single = singleSettings(local, [...read.map(({ layer }) => layer.entries), variables], problems, isLenient);
    return 'problems' in single ? single : { ...single, named: null };
  }
  const over = [local?.entries ?? new Map(), variables];
  const layers = { config: config.reviewers, local: local?.reviewers ?? new Map(), over, env, isLenient, layered };
  const shared = { maxCalls: local?.maxCalls ?? config.maxCalls, fallback: config.fallback };
  const settled = namedSettings({ ...layers, ...shared }, problems);
  if (settled === null) return { problems };
  const { named, fallback } = settled;
  return { config: fallback, from: fallback.from ?? {}, named };
}

// isLenient is for --law-from, where the config is another commit's and this machine's file may be newer.
export function settle(texts: ConfigText[], env: Variables, isLenient = false): Settings {
  const problems: SettingProblem[] = [];
  const found = texts.flatMap(({ file, text }) => (text === null ? [] : [{ file, layer: entriesOf(file, text, problems) }]));
  const read = found.flatMap(({ file, layer }) => (layer === null ? [] : [{ file, layer }]));
  if (read.length < found.length) return { problems };
  const settled = reviewersOf({ read, env, isLenient }, problems);
  if ('problems' in settled) return settled;
  const layers = read.map(({ layer }) => layer);
  const base = layers.find((layer) => layer.base !== null)?.base ?? null;
  const memory = layers.find((layer) => layer.memory !== null)?.memory ?? null;
  return { ...settled, base, memory };
}

export function inFile(problems: SettingProblem[]): ConfigProblem[] {
  return problems.map(({ line, message }) => ({ line: line ?? 1, message }));
}

export function parseConfig(text: string): { config: ReviewerConfig } | { problems: ConfigProblem[] } {
  const settled = settle([{ file: CONFIG, text }], {});
  return 'problems' in settled ? { problems: inFile(settled.problems) } : { config: settled.config };
}
