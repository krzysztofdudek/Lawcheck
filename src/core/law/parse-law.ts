import { isMap, LineCounter } from 'yaml';
import type { YAMLMap } from 'yaml';
import { LAW_RULES, LAW_TYPES } from '../report/limits.js';
import { count } from '../text/numbers.js';
import { compileList } from './glob.js';
import { ID, KEY_TEXT, TOP_KEYS } from './keys.js';
import { READ_ENDINGS } from './languages.js';
import { LawNodes } from './law-nodes.js';
import type { Field } from './law-nodes.js';
import type { Folders, Law, LawProblem, Rule, TypeDef, Unknown } from './law.js';
import { parseUnique, YamlNodes } from './nodes.js';
import { readRules } from './read-rules.js';
import { TypeReader } from './read-types.js';

const VERSION = /^\d+\.\d+\.\d+$/;
const NO_FOLDERS: Folders = { patterns: [], matches: () => false };

export interface ParsedLaw {
  law: Law | null;
  problems: LawProblem[];
  // The number of 'lawcheck', or null where the law gives none that can be read.
  version: string | null;
  unknowns: Unknown[];
}

export function parseLaw(text: string): ParsedLaw {
  const counter = new LineCounter();
  const { doc, errors } = parseUnique(text, counter);
  if (errors.length === 0) return new LawReader(new LawNodes(new YamlNodes(doc, counter))).read();
  const said = ({ message, whole }: (typeof errors)[number]) => (whole === true ? message : `the law does not parse: ${message.split('\n')[0]}`);
  const problems = errors.map((error) => ({ line: counter.linePos(error.pos).line, message: said(error) }));
  return { law: null, problems, version: null, unknowns: [] };
}

function typeCount(types: YAMLMap): number {
  let count = 0;
  for (const pair of types.items) {
    count++;
    const below = isMap(pair.value) ? pair.value.get('types', true) : undefined;
    if (isMap(below)) count += typeCount(below);
  }
  return count;
}

class LawReader {
  private readonly typeReader: TypeReader;
  private rules = new Map<string, Rule>();
  private types: TypeDef[] = [];
  private required = NO_FOLDERS;
  private ignored = NO_FOLDERS;
  private signers: Map<string, string> | null = null;
  private data: string[] | null = null;
  private version: string | null = null;

  constructor(private readonly nodes: LawNodes) {
    this.typeReader = new TypeReader(nodes);
  }

  read(): ParsedLaw {
    const { problems } = this.nodes;
    const top = this.nodes.top();
    if (top === null) return this.failed();
    let sawVersion = false;
    for (const pair of top.items) {
      const field = this.nodes.field(pair);
      if (field.key === 'lawcheck') sawVersion = true;
      this.readField(field);
      if (problems.at(-1)?.tooLarge) return this.failed();
    }
    if (!sawVersion) this.nodes.problem(1, "the law has no key 'lawcheck'");
    this.unknownNames();
    const { version, data, rules, types, required, ignored, signers } = this;
    if (problems.length > 0 || version === null) return this.failed();
    const law = { version, data, rules, types, byId: this.typeReader.byId, required, ignored, signers };
    return { law, problems: [], version, unknowns: [] };
  }

  private failed(): ParsedLaw {
    const { problems, unknowns } = this.nodes;
    return { law: null, problems, version: this.version, unknowns };
  }

  private readField(field: Field): void {
    const { key, line, value } = field;
    if (key === 'lawcheck') this.readVersion(field);
    else if (key === 'required') this.required = this.folders(field);
    else if (key === 'ignored') this.ignored = this.folders(field);
    else if (key === 'signers') this.signers = this.readSigners(field);
    else if (key === 'data') this.data = this.readData(field);
    else if (key !== 'rules' && key !== 'types') this.nodes.unknown(field, TOP_KEYS, 'at the top of the law');
    else if (!this.nodes.mapping(value, line, `'${key}'`)) return;
    else if (key === 'rules' && !this.tooMany(line, value.items.length, LAW_RULES, key)) this.rules = readRules(this.nodes, value);
    else if (key === 'types' && !this.tooMany(line, typeCount(value), LAW_TYPES, key)) this.types = this.typeReader.read(value, null);
  }

  private tooMany(line: number, held: number, most: number, what: string): boolean {
    if (held <= most) return false;
    this.nodes.problems.push({ line, message: `the law holds ${count(held)} ${what}, more than the ${count(most)} a law may hold`, tooLarge: true });
    return true;
  }

  private readVersion({ line, value }: Field): void {
    const version = this.nodes.string(value, line, "'lawcheck'");
    if (version === null) return;
    if (VERSION.test(version)) this.version = version;
    else this.nodes.problem(line, `'lawcheck' is '${version}'; it takes MAJOR.MINOR.PATCH`);
  }

  private readData({ line, value }: Field): string[] | null {
    const items = this.nodes.strings(value, line, "'data'");
    if (items === null) return null;
    for (const { text, line: at } of items) {
      if (!/^\.[^./\\]+$/.test(text)) this.nodes.problem(at, `'data' takes endings such as '.avsc', and '${text}' is none`);
      else if (READ_ENDINGS.includes(text.toLowerCase())) this.nodes.problem(at, `'data' names '${text}', an ending of a language Lawcheck reads`);
    }
    return items.map(({ text }) => text.toLowerCase());
  }

  private folders({ key, line, value }: Field): Folders {
    const patterns = this.nodes.patterns(value, line, { what: `'${key}'`, owner: `'${key}'`, mayBeEmpty: true });
    return patterns === null || patterns.length === 0 ? NO_FOLDERS : { patterns, matches: compileList(patterns) };
  }

  private readSigners({ line, value }: Field): Map<string, string> | null {
    if (!this.nodes.mapping(value, line, "'signers'")) return null;
    if (value.items.length === 0) {
      this.nodes.problem(line, "'signers' names no signer");
      return null;
    }
    const signers = new Map<string, string>();
    for (const pair of value.items) {
      const { key: name, line: at, value: given } = this.nodes.field(pair);
      if (!ID.test(name)) this.nodes.problem(at, `the signer name '${name}' is not kebab-case`);
      const key = this.nodes.string(given, at, `the key of signer '${name}'`);
      if (key === null) continue;
      if (KEY_TEXT.test(key)) signers.set(name, key);
      else this.nodes.problem(at, `the key of signer '${name}' is no Ed25519 public key: it takes 43 characters of base64url`);
    }
    return signers;
  }

  private unknownNames(): void {
    for (const { owner, id, line } of this.typeReader.rules) {
      const rule = this.rules.get(id);
      if (rule === undefined) this.nodes.problem(line, `type '${owner}' lists the rule '${id}', which the law does not have`);
      else if (rule.scope === 'project') this.nodes.problem(line, `type '${owner}' lists the rule '${id}', which is about the whole project and needs no type`);
    }
    for (const { owner, id, line } of this.typeReader.used) {
      if (!this.typeReader.byId.has(id)) this.nodes.problem(line, `'may_use' of type '${owner}' names '${id}', which is no type of the law`);
    }
  }
}
