import { readFileSync } from 'node:fs';
import type { Change, Tree } from './git.ts';
import type { Record } from './markdown.ts';
import type { readSource } from './source.ts';

export type Config = {
  weakenings: string;
  tests: string[];
  specs: string[];
  promiseTables: { [file: string]: string };
  rulings: string;
  docs: string[];
  // One file of numbers, or several whose constants the guard reads as one table.
  numbers: string | string[];
  sabotage: string;
  runes: string;
  platformReasons: { file: string; export: string; call: string };
  shrinkOnly: string[];
  selection: { tests: { file: string; export: string }; promises: { file: string; export: string }; nightly: string[] };
  paths: { guard: string[]; ci: string[]; harness: string[]; expected: string[]; law: string[] };
  roles: { [role: string]: string };
  approvers: { [kind: string]: string[] };
  stronger: string;
  ratchets: Array<string | { file: string; lists: string[] }>;
};

export type Direction = 'higher' | 'lower' | 'fixed';

export function loadConfig(path = new URL('./config.json', import.meta.url)): Config {
  return JSON.parse(readFileSync(path, 'utf8')) as Config;
}

export const RECORD_KINDS = [
  'test-removed',
  'expected-changed',
  'docs-example-changed',
  'sabotage-changed',
  'sabotage-removed',
  'harness-changed',
  'promise-changed',
  'guard-changed',
  'ci-changed',
  'threshold-lowered',
  'ratchet-grew',
  'law-changed',
  'platform-narrowed',
] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];

export type NeverKind = 'only-added' | 'todo-added' | 'skip-unlisted' | 'number-unclassified' | 'number-unreadable' | 'weakenings-rewritten' | 'record-invalid' | 'sabotage-guard-kept' | 'list-unreadable' | 'platform-unlisted';

export const PATH_KINDS = new Set<string>(['expected-changed', 'harness-changed', 'guard-changed', 'ci-changed', 'law-changed']);
export const OWNER_LIKE = new Set<string>(['promise-changed', 'guard-changed', 'ci-changed', 'threshold-lowered']);

export type Weakening = {
  kind: RecordKind | NeverKind;
  subject: string;
  state?: string;
  where: string;
  detail: string;
  testId?: string;
  promise?: string;
};

export type Finding = Weakening & {
  cleared: boolean;
  record?: Record;
  why: string[];
  needs?: string;
  needsBase?: boolean;
  approves?: string;
  anchors?: string;
};

export type Report = {
  base: string;
  mergeBase: string;
  head: string;
  findings: Finding[];
  records: Array<{ record: Record; valid: boolean; matched: boolean; why: string[] }>;
  notes: string[];
  passed: boolean;
};

export type Sources = Map<string, ReturnType<typeof readSource>>;

// What every check of one judgment reads: the trees of the merge base, the head and the base whose guard judges, the change between them, the tests of each side, and where a weakening goes.
export interface Judging {
  config: Config;
  before: Tree;
  after: Tree;
  judgeTree: Tree;
  diff: Change[];
  renamedFrom: Map<string, string>;
  beforeSources: Sources;
  afterSources: Sources;
  add: (w: Weakening) => void;
}

export function count<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const item of items) out.set(key(item), (out.get(key(item)) ?? 0) + 1);
  return out;
}
