import { isMap, isScalar } from 'yaml';
import type { Node as YamlNode, Pair, YAMLMap } from 'yaml';
import { unknownKey } from '../law/nodes.js';
import type { YamlNodes } from '../law/nodes.js';
import { LEAST_MEMORY } from '../report/limits.js';
import { CONFIG, LOCAL_CONFIG } from '../report/paths.js';
import { RUNNER_ONE_LINE, RUNNERS, runnerOf, unknownRunner } from './runners.js';
import { REVIEWER_KEYS, TOP_KEYS } from './settings.js';
import type { ReviewerKey, SettingProblem } from './settings.js';
import { describe, numberOf, stringOf } from './values.js';
import type { Entries } from './values.js';

const KEY_PLACES = "set LAWCHECK_REVIEWER_KEY, or the provider's own ANTHROPIC_API_KEY, OPENAI_API_KEY or GOOGLE_API_KEY, in the environment";

export class ConfigReader {
  readonly problems: SettingProblem[] = [];
  base: string | null = null;
  memory: number | null = null;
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
    if (isMap(top)) for (const pair of top.items) this.readTop(pair, entries);
    else this.problem(this.nodes.lineOf(top), `the config takes a mapping, not ${describe(top)}`);
    return entries;
  }

  private readTop(pair: Pair, entries: Entries): void {
    const key = this.keyOf(pair);
    if (key === null) return;
    const line = this.nodes.lineOf(pair.key);
    if (key === 'reviewer') this.readReviewer(this.nodes.resolve(pair.value), line, entries);
    else if (key === 'runner') this.readRunner(this.nodes.resolve(pair.value), line);
    else if (key === 'base') this.readBase(this.nodes.resolve(pair.value), line);
    else if (key === 'memory') this.readMemory(this.nodes.resolve(pair.value), line);
    else if (key === 'keys') this.noKeys('keys', line);
    else this.problem(line, unknownKey(key, this.local ? ['reviewer'] : TOP_KEYS, 'at the top of the config'));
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

  private readReviewer(value: YamlNode | null, section: number, entries: Entries): void {
    if (isMap(value)) for (const pair of (value as YAMLMap).items) this.readSetting(pair, section, entries);
    else this.problem(section, `'reviewer' takes a mapping, not ${describe(value)}`);
  }

  private readSetting(pair: Pair, section: number, entries: Entries): void {
    const key = this.keyOf(pair);
    if (key === null) return;
    const line = this.nodes.lineOf(pair.key);
    if (key === 'keys') this.noKeys('reviewer.keys', line);
    else if (key === 'endpoint') this.problem(line, 'reviewer.endpoint is not read: the address comes from the variable LAWCHECK_REVIEWER_ENDPOINT');
    else if (!(REVIEWER_KEYS as readonly string[]).includes(key)) this.problem(line, unknownKey(key, [...REVIEWER_KEYS], "in 'reviewer'"));
    else entries.set(key as ReviewerKey, { value: this.nodes.resolve(pair.value), name: `reviewer.${key}`, file: this.file, line, section });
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
