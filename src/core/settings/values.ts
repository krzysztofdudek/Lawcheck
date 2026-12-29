import { isScalar } from 'yaml';
import type { Node as YamlNode } from 'yaml';
import { kindOf } from '../law/nodes.js';
import type { ReviewerKey } from './settings.js';

export interface Entry {
  value: YamlNode | null;
  // reviewer.<key>, reviewers.<name>.<key> or max_calls in a file, the variable's name in the environment.
  name: string;
  file: string | null;
  line: number | null;
  // The line of the reviewer section that holds the entry.
  section: number | null;
}

export type Entries = Map<ReviewerKey, Entry>;

export function numberOf(value: YamlNode | null): number | null {
  return isScalar(value) && typeof value.value === 'number' && Number.isFinite(value.value) ? value.value : null;
}

export function stringOf(value: YamlNode | null): string | null {
  return isScalar(value) && typeof value.value === 'string' ? value.value : null;
}

export function describe(value: YamlNode | null): string {
  const given = isScalar(value) ? value.value : null;
  if (typeof given === 'string') return `the string ${JSON.stringify(given)}`;
  if (typeof given === 'number' || typeof given === 'bigint' || typeof given === 'boolean') return String(given);
  return kindOf(value);
}
