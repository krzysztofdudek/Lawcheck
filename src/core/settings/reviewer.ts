import { nearPart } from '../text/near.js';
import { DEFAULT_CONFIG, PROGRAM_PROVIDERS, PROVIDERS, REVIEWER_VARIABLES } from './settings.js';
import type { ProviderName, ReviewerConfig, ReviewerKey, ReviewerSettled, SettingProblem, Sources } from './settings.js';
import { describe, numberOf, stringOf } from './values.js';
import type { Entries, Entry } from './values.js';

// A model name goes to a program as one argument; 256 characters is far above any real name and far below what a command line can carry.
const MAX_MODEL = 256;

interface Bounds {
  min: number;
  max: number;
  says: string;
}

const AT_LEAST_ONE: Bounds = { min: 1, max: Infinity, says: 'an integer of at least 1' };

class ReviewerSettings {
  private readonly config: ReviewerConfig = { ...DEFAULT_CONFIG };

  constructor(
    private readonly seen: Entries,
    private readonly problems: SettingProblem[],
    private readonly name: string | null,
  ) {}

  read(): ReviewerConfig {
    const { config } = this;
    config.provider = this.provider();
    config.model = this.model();
    const program = config.provider === null ? undefined : PROGRAM_PROVIDERS[config.provider];
    if (program !== undefined) {
      config.timeout = 300;
      config.parallel = 1;
    } else if (config.provider === 'ollama') {
      config.timeout = 300;
      config.temperature = 0;
    }
    config.timeout = this.integer('timeout', { min: 1, max: 86400, says: 'an integer of seconds from 1 to 86400' }) ?? config.timeout;
    config.maxChars = this.integer('max_chars', AT_LEAST_ONE) ?? config.maxChars;
    config.parallel = this.integer('parallel', AT_LEAST_ONE) ?? config.parallel;
    config.maxCalls = this.integer('max_calls', { min: 0, max: Infinity, says: 'an integer of at least 0' }) ?? config.maxCalls;
    const temperature = this.temperature(program);
    if (temperature !== null) config.temperature = temperature;
    return config;
  }

  private provider(): ProviderName | null {
    const entry = this.seen.get('provider');
    if (entry === undefined) return null;
    const name = stringOf(entry.value);
    if (name === null) this.problem(entry, `${entry.name} takes one of ${PROVIDERS.join(', ')}, not ${describe(entry.value)}`);
    else if ((PROVIDERS as readonly string[]).includes(name)) return name as ProviderName;
    else this.problem(entry, `the provider '${name}' is unknown${nearPart(name, [...PROVIDERS])}; this version has ${PROVIDERS.join(', ')}`);
    return null;
  }

  private model(): string | null {
    const entry = this.seen.get('model');
    if (entry === undefined) {
      this.needsModel();
      return null;
    }
    const text = stringOf(entry.value);
    if (text !== null && text.trim() !== '' && text.length <= MAX_MODEL && !/[\u0000-\u001f\u007f]/.test(text)) return text;
    const what = text !== null && text.length > MAX_MODEL ? `a string of ${text.length} characters` : describe(entry.value);
    this.problem(entry, `${entry.name} takes a non-empty string of at most ${MAX_MODEL} characters with no control character, not ${what}`);
    return null;
  }

  private needsModel(): void {
    const { provider } = this.config;
    if (provider === null || PROGRAM_PROVIDERS[provider] !== undefined) return;
    const entry = this.seen.get('provider')!;
    const where = entry.file === null ? `a model in ${REVIEWER_VARIABLES.model}, since ${entry.name} names the provider` : this.name === null ? 'reviewer.model' : `reviewers.${this.name}.model`;
    this.problem(entry, `the provider '${provider}' needs ${where}`, entry.section);
  }

  private integer(key: ReviewerKey, { min, max, says }: Bounds): number | null {
    const entry = this.seen.get(key);
    if (entry === undefined) return null;
    const value = numberOf(entry.value);
    if (value !== null && Number.isInteger(value) && value >= min && value <= max) return value;
    this.problem(entry, `${entry.name} takes ${says}, not ${describe(entry.value)}`);
    return null;
  }

  private temperature(program: string | undefined): number | null {
    const entry = this.seen.get('temperature');
    if (entry === undefined) return null;
    const value = numberOf(entry.value);
    if (program !== undefined) this.problem(entry, `${entry.name} does not go with the provider ${this.config.provider}, which runs at its own; take it out`);
    else if (value === null || value < 0) this.problem(entry, `${entry.name} takes a number of at least 0, not ${describe(entry.value)}`);
    else return value;
    return null;
  }

  private problem(entry: Entry, message: string, line: number | null = entry.line): void {
    this.problems.push({ file: entry.file, line, message });
  }
}

export function reviewerSettings(seen: Entries, problems: SettingProblem[], name: string | null = null): ReviewerSettled {
  const config = new ReviewerSettings(seen, problems, name).read();
  if (problems.length > 0) return { problems };
  const from: Sources = {};
  for (const [key, entry] of seen) from[key] = entry.file ?? entry.name;
  return { config, from };
}
