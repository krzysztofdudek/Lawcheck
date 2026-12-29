import { SETTING_NAMES } from '../report/next-steps.js';
import type { SettingNames } from '../report/next-steps.js';

export const PROVIDERS = ['anthropic', 'openai', 'google', 'openai-compatible', 'ollama', 'claude-code', 'codex', 'gemini-cli', 'copilot-cli', 'antigravity-cli'] as const;
export type ProviderName = (typeof PROVIDERS)[number];

export const PROGRAM_PROVIDERS: Partial<Record<ProviderName, string>> = {
  'claude-code': 'claude',
  codex: 'codex',
  'gemini-cli': 'gemini',
  'copilot-cli': 'copilot',
  'antigravity-cli': 'agy',
};

export const TOP_KEYS = ['reviewer', 'reviewers', 'default_reviewer', 'max_calls', 'runner', 'base', 'memory'];
export const LOCAL_KEYS = ['reviewer', 'reviewers', 'max_calls'];
export const REVIEWER_KEYS = ['provider', 'model', 'timeout', 'temperature', 'max_chars', 'parallel', 'max_calls'] as const;
export type ReviewerKey = (typeof REVIEWER_KEYS)[number];

export const REVIEWER_VARIABLES: Record<ReviewerKey, string> = {
  provider: 'LAWCHECK_REVIEWER_PROVIDER',
  model: 'LAWCHECK_REVIEWER_MODEL',
  timeout: 'LAWCHECK_REVIEWER_TIMEOUT',
  temperature: 'LAWCHECK_REVIEWER_TEMPERATURE',
  max_chars: 'LAWCHECK_REVIEWER_MAX_CHARS',
  parallel: 'LAWCHECK_REVIEWER_PARALLEL',
  max_calls: 'LAWCHECK_REVIEWER_MAX_CALLS',
};

// The variables that give one name its address and its key. key is null when no Lawcheck key goes to that name; keyName is what a next step then names.
export interface NameVariables {
  endpoint: string;
  key: string | null;
  keyName: string;
}

// Where each value in force came from: a file, or the name of a variable. A key with no entry has its default. Under SETTING_NAMES, for a reviewer with a name, the setting that a next step names for each key.
export type Sources = Partial<Record<ReviewerKey, string>> & { [SETTING_NAMES]?: SettingNames };

export interface ReviewerConfig {
  provider: ProviderName | null;
  model: string | null;
  timeout: number;
  // Absent unless it is set, and then a request carries none: many models refuse any temperature but their own.
  temperature?: number;
  maxChars: number;
  parallel: number;
  maxCalls: number;
  // Where each value was set, so that a next step names the place that wins.
  from?: Sources;
  // Absent for the single reviewer, which has no name.
  name?: string;
  variables?: NameVariables;
}

export const DEFAULT_CONFIG: ReviewerConfig = {
  provider: null,
  model: null,
  timeout: 60,
  maxChars: 50000,
  parallel: 4,
  maxCalls: 100,
};

export interface ConfigProblem {
  line: number;
  message: string;
}

// A problem of the settings of one machine: file is null for a variable, which has no line either.
export interface SettingProblem {
  file: string | null;
  line: number | null;
  message: string;
  // The step for a problem that has one of its own, without the command that follows it.
  next?: string;
}

// memory is what a run may hold, in MiB, or null for the default. config is the reviewer that judges a rule that names none, and named holds every reviewer of `reviewers`, or null for the single `reviewer`.
export interface Settled {
  config: ReviewerConfig;
  from: Sources;
  named: Map<string, ReviewerConfig> | null;
  base: string | null;
  memory: number | null;
}

export type Settings = Settled | { problems: SettingProblem[] };

export type ReviewerSettled = Pick<Settled, 'config' | 'from'> | { problems: SettingProblem[] };
