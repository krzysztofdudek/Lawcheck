import { isMap, isScalar } from 'yaml';
import type { Node as YamlNode, Pair, YAMLMap } from 'yaml';
import { unknownKey } from '../law/nodes.js';
import type { YamlNodes } from '../law/nodes.js';
import { LEAST_MEMORY } from '../report/limits.js';
import { CONFIG, LOCAL_CONFIG } from '../report/paths.js';
import { ID } from '../law/keys.js';
import { RUNNER_ONE_LINE, RUNNERS, runnerOf, unknownRunner } from './runners.js';
import { LOCAL_KEYS, REVIEWER_KEYS, TOP_KEYS } from './settings.js';
import type { ReviewerKey, SettingProblem } from './settings.js';
import { describe, numberOf, stringOf } from './values.js';
import type { Entries, Entry } from './values.js';

interface Section {
  line: number;
  entries: Entries;
  // The setting that holds the keys, as the file writes it.
  section: string;
  // The name, or null for the single `reviewer`.
  name: string | null;
}

// The end of a variable that gives one name its address or its key. Ids hold no underscore, so two names never give one variable.
export function variableSuffix(name: string): string {
  return name.toUpperCase().replace(/-/g, '_');
}

const KEY_PLACES = "set LAWCHECK_REVIEWER_KEY, or the provider's own ANTHROPIC_API_KEY, OPENAI_API_KEY or GOOGLE_API_KEY, in the environment";

// One name of `reviewers`: its settings and the line of the name.
export interface NamedEntries {
  entries: Entries;
  line: number;
}

export class ConfigReader {
  readonly problems: SettingProblem[] = [];
  base: string | null = null;
  memory: number | null = null;
  // The keys of several reviewers; null when the file leaves them out.
  reviewers: Map<string, NamedEntries> | null = null;
  fallback: Entry | null = null;
  maxCalls: Entry | null = null;
  private readonly local: boolean;

  constructor(
    private readonly nodes: YamlNodes,
    private readonly text: string,
    private readonly file: string,
  ) {
    this.local = file === LOCAL_CONFIG;
  }

  read(): Entries {
    const entries: Entries = new Map();
    const top = this.nodes.top();
    if (top === null || (isScalar(top) && top.value === null)) return entries;
    if (!isMap(top)) {
      this.problem(this.nodes.lineOf(top), `the config takes a mapping, not ${describe(top)}`);
      return entries;
    }
    const lines = new Map<string, number>();
    for (const pair of top.items) {
      const key = this.keyOf(pair);
      if (key === null) continue;
      lines.set(key, this.nodes.lineOf(pair.key));
      this.readTop(key, pair, entries);
    }
    this.together(lines);
    return entries;
  }

  // Which keys of the top may stand beside each other. A local file may set max_calls alone, over a config that names reviewers.
  private together(lines: Map<string, number>): void {
    const named = lines.get('reviewers');
    if (named !== undefined && lines.has('reviewer')) this.problem(named, "'reviewer' and 'reviewers' do not go together; ask the user to keep one of them");
    if (named !== undefined || this.local) return;
    for (const key of ['default_reviewer', 'max_calls']) {
      const line = lines.get(key);
      const way = key === 'max_calls' ? 'reviewer.max_calls' : 'no default_reviewer';
      if (line !== undefined) this.problem(line, `'${key}' goes with 'reviewers', and the file has none; ask the user to take it out, since with one reviewer the file takes ${way}`);
    }
  }

  private readTop(key: string, pair: Pair, entries: Entries): void {
    const line = this.nodes.lineOf(pair.key);
    if (key === 'reviewer') this.readReviewer(this.nodes.resolve(pair.value), line, entries);
    else if (key === 'reviewers') this.readReviewers(this.nodes.resolve(pair.value), line);
    else if (key === 'default_reviewer') this.readDefault(this.nodes.resolve(pair.value), line);
    else if (key === 'max_calls') this.maxCalls = { value: this.nodes.resolve(pair.value), name: 'max_calls', file: this.file, line, section: line };
    else if (key === 'runner') this.readRunner(this.nodes.resolve(pair.value), line);
    else if (key === 'base') this.readBase(this.nodes.resolve(pair.value), line);
    else if (key === 'memory') this.readMemory(this.nodes.resolve(pair.value), line);
    else if (key === 'keys') this.noKeys('keys', line);
    else this.problem(line, unknownKey(key, this.local ? LOCAL_KEYS : TOP_KEYS, 'at the top of the config'));
  }

  private readRunner(value: YamlNode | null, line: number): void {
    if (this.local) {
      this.problem(line, `runner is not read from ${LOCAL_CONFIG}: the plugin takes it from ${CONFIG} alone`);
      return;
    }
    const name = isScalar(value) && value.value !== null ? String(value.value) : '';
    if (!(RUNNERS as readonly string[]).includes(name)) this.problem(line, unknownRunner(isScalar(value) ? (value.source ?? name) : name));
    else if (runnerOf(this.text) !== name) this.problem(line, RUNNER_ONE_LINE);
  }

  private readBase(value: YamlNode | null, line: number): void {
    if (this.local) {
      this.problem(line, `base is not read from ${LOCAL_CONFIG}; one machine sets LAWCHECK_BASE`);
      return;
    }
    const name = stringOf(value);
    if (name === null || !/^[^-\p{Cc}]\P{Cc}*$/u.test(name)) this.problem(line, `base takes a branch, a tag or a commit, not ${describe(value)}${numberOf(value) === null ? '' : '; write a name of digits in quotes'}`);
    else this.base = name;
  }

  private readMemory(value: YamlNode | null, line: number): void {
    if (this.local) {
      this.problem(line, `memory is not read from ${LOCAL_CONFIG}; each machine takes what it has of the value in ${CONFIG}`);
      return;
    }
    const given = numberOf(value);
    if (Number.isSafeInteger(given) && given! >= LEAST_MEMORY) this.memory = given;
    else this.problem(line, `memory takes a whole number of MiB of at least ${LEAST_MEMORY}, not ${describe(value)}`);
  }

  private readDefault(value: YamlNode | null, line: number): void {
    if (this.local) this.problem(line, `default_reviewer is not read from ${LOCAL_CONFIG}: which reviewer judges is the law's, the same on every machine; ask the user to set it in ${CONFIG}`);
    else this.fallback = { value, name: 'default_reviewer', file: this.file, line, section: line };
  }

  private readReviewers(value: YamlNode | null, line: number): void {
    if (!isMap(value) || (value as YAMLMap).items.length === 0) {
      this.problem(line, `'reviewers' takes a mapping of at least one name to its settings, ${isMap(value) ? 'and this mapping is empty' : `not ${describe(value)}`}`);
      return;
    }
    this.reviewers = new Map();
    for (const pair of (value as YAMLMap).items) this.readNamed(pair);
  }

  private readNamed(pair: Pair): void {
    const name = this.keyOf(pair);
    if (name === null) return;
    const line = this.nodes.lineOf(pair.key);
    if (!ID.test(name)) {
      this.problem(line, `the reviewer name '${name}' is not kebab-case`);
      return;
    }
    const entries: Entries = new Map();
    this.readSection(this.nodes.resolve(pair.value), { line, entries, section: `reviewers.${name}`, name });
    this.reviewers?.set(name, { entries, line });
  }

  private readReviewer(value: YamlNode | null, line: number, entries: Entries): void {
    this.readSection(value, { line, entries, section: 'reviewer', name: null });
  }

  private readSection(value: YamlNode | null, into: Section): void {
    if (isMap(value)) for (const pair of (value as YAMLMap).items) this.readSetting(pair, into);
    else this.problem(into.line, `'${into.section}' takes a mapping, not ${describe(value)}`);
  }

  private readSetting(pair: Pair, { line: sectionLine, entries, section, name }: Section): void {
    const key = this.keyOf(pair);
    if (key === null) return;
    const line = this.nodes.lineOf(pair.key);
    const known = REVIEWER_KEYS.filter((one) => name === null || one !== 'max_calls');
    const address = name === null ? 'LAWCHECK_REVIEWER_ENDPOINT' : `LAWCHECK_REVIEWER_ENDPOINT_${variableSuffix(name)}`;
    if (key === 'keys') this.noKeys(`${section}.keys`, line);
    else if (key === 'endpoint') this.problem(line, `${section}.endpoint is not read: the address comes from the variable ${address}`);
    else if (key === 'max_calls' && name !== null) this.problem(line, `${section}.max_calls is not read: the reviewers share one limit; ask the user to write max_calls at the top of the file`);
    else if (!(known as string[]).includes(key)) this.problem(line, unknownKey(key, [...known], `in '${section}'`));
    else {
      const entry = { value: this.nodes.resolve(pair.value), name: `${section}.${key}`, file: this.file, line, section: sectionLine };
      entries.set(key as ReviewerKey, entry);
    }
  }

  private noKeys(name: string, line: number): void {
    const into = this.local ? LOCAL_CONFIG : 'a committed file';
    const message = `${name} holds a key, and a key never goes into ${into}; ${KEY_PLACES}`;
    this.problems.push({ file: this.file, line, message, next: `ask the user to take ${name} out of ${this.file}` });
  }

  private keyOf(pair: Pair): string | null {
    const { text, problem } = this.nodes.key(pair);
    if (problem === null) return text;
    this.problem(this.nodes.lineOf(pair.key), problem);
    return null;
  }

  private problem(line: number, message: string): void {
    this.problems.push({ file: this.file, line, message });
  }
}
