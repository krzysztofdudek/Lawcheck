import { LineCounter, Scalar } from 'yaml';
import { YamlNodes, parseUnique } from '../law/nodes.js';
import { CONFIG } from '../report/paths.js';
import { ConfigReader } from './read-config.js';
import { reviewerSettings } from './reviewer.js';
import { REVIEWER_KEYS, REVIEWER_VARIABLES } from './settings.js';
import type { ConfigProblem, ReviewerConfig, SettingProblem, Settings } from './settings.js';
import type { Entries } from './values.js';

export type Variables = Record<string, string | undefined>;

export interface ConfigText {
  file: string;
  text: string | null;
}

function entriesOf(file: string, text: string, problems: SettingProblem[]): { entries: Entries; memory: number | null } | null {
  const counter = new LineCounter();
  const { doc, errors } = parseUnique(text, counter);
  for (const error of errors) problems.push({ file, line: counter.linePos(error.pos).line, message: `the config does not parse: ${error.message.split('\n')[0]}` });
  if (errors.length > 0) return null;
  const reader = new ConfigReader(new YamlNodes(doc, counter), text, file);
  const entries = reader.read();
  problems.push(...reader.problems);
  return { entries, memory: reader.memory };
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

export function settle(texts: ConfigText[], env: Variables): Settings {
  const problems: SettingProblem[] = [];
  const read = texts.flatMap(({ file, text }) => (text === null ? [] : [entriesOf(file, text, problems)]));
  const layers = read.filter((layer) => layer !== null);
  if (layers.length < read.length) return { problems };
  const settled = reviewerSettings(layered([...layers.map((layer) => layer.entries), fromVariables(env)]), problems);
  return 'problems' in settled ? settled : { ...settled, memory: layers.find((layer) => layer.memory !== null)?.memory ?? null };
}

export function inFile(problems: SettingProblem[]): ConfigProblem[] {
  return problems.map(({ line, message }) => ({ line: line ?? 1, message }));
}

export function parseConfig(text: string): { config: ReviewerConfig } | { problems: ConfigProblem[] } {
  const settled = settle([{ file: CONFIG, text }], {});
  return 'problems' in settled ? { problems: inFile(settled.problems) } : { config: settled.config };
}
