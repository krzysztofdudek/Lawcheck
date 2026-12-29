import { isScalar } from 'yaml';
import type { YAMLMap } from 'yaml';
import { firstLine } from '../text/lines.js';
import { nearPart } from '../text/near.js';
import { compileList } from './glob.js';
import { ID, TYPE_KEYS } from './keys.js';
import { LANGUAGES } from './languages.js';
import type { Field, LawNodes } from './law-nodes.js';
import type { TypeDef } from './law.js';
import { kindOf } from './nodes.js';

// An id that a type names in one of its lists, kept until the whole law is read and every id is known.
export interface Named {
  owner: string;
  id: string;
  line: number;
}

export class TypeReader {
  readonly byId = new Map<string, TypeDef>();
  readonly rules: Named[] = [];
  readonly used: Named[] = [];
  private readonly open = new Set<unknown>();

  constructor(private readonly nodes: LawNodes) {}

  read(map: YAMLMap, parent: TypeDef | null): TypeDef[] {
    const out: TypeDef[] = [];
    for (const pair of map.items) {
      const { key: id, line, value } = this.nodes.field(pair);
      if (!ID.test(id)) this.problem(line, `the type id '${id}' is not kebab-case`);
      else if (this.byId.has(id)) this.problem(line, `the type id '${id}' appears twice in the law`);
      if (!this.nodes.mapping(value, line, `type '${id}'`)) continue;
      if (this.open.has(value)) {
        this.problem(line, `type '${id}' is, through an alias, a type that holds it`);
        continue;
      }
      const type: TypeDef = {
        id, about: null, paths: [], matches: () => false, content: null, expression: null,
        rules: [], types: [], parent, line, mayUse: null, waivers: null, language: null,
      };
      if (!this.byId.has(id)) this.byId.set(id, type);
      this.readFields(value, type);
      out.push(type);
    }
    return out;
  }

  private problem(line: number, message: string): void {
    this.nodes.problem(line, message);
  }

  private readFields(map: YAMLMap, type: TypeDef): void {
    let sawPaths = false;
    for (const pair of map.items) {
      const field = this.nodes.field(pair);
      if (field.key === 'paths') sawPaths = true;
      if (field.key === 'types') this.readBelow(map, field, type);
      else this.readField(field, type);
    }
    if (!sawPaths) this.problem(type.line, `type '${type.id}' has no 'paths'`);
  }

  private readBelow(holder: YAMLMap, { line, value }: Field, type: TypeDef): void {
    if (!this.nodes.mapping(value, line, `'types' of type '${type.id}'`)) return;
    this.open.add(holder);
    type.types = this.read(value, type);
    this.open.delete(holder);
  }

  private readField(field: Field, type: TypeDef): void {
    const { key, line, value } = field;
    const what = `'${key}' of type '${type.id}'`;
    if (key === 'about') type.about = this.nodes.line(value, line, what);
    else if (key === 'paths') this.readPaths(field, type);
    else if (key === 'content') this.readContent(field, type);
    else if (key === 'rules') type.rules.push(...(this.names(field, type.id, this.rules) ?? []));
    else if (key === 'may_use') type.mayUse = this.names(field, type.id, this.used);
    else if (key === 'language') this.readLanguage(field, type);
    else if (key !== 'waivers') this.nodes.unknown(field, TYPE_KEYS, `in type '${type.id}'`);
    else if (isScalar(value) && typeof value.value === 'boolean') type.waivers = value.value;
    else this.problem(line, `${what} takes true or false, not ${kindOf(value)}`);
  }

  private readPaths({ line, value }: Field, type: TypeDef): void {
    const owner = `type '${type.id}'`;
    const patterns = this.nodes.patterns(value, line, { what: `'paths' of ${owner}`, owner, mayBeEmpty: false });
    if (patterns === null) return;
    type.paths = patterns;
    type.matches = compileList(patterns);
  }

  private readContent({ line, value }: Field, type: TypeDef): void {
    const text = this.nodes.string(value, line, `'content' of type '${type.id}'`);
    if (text === null) return;
    try {
      type.content = new RegExp(text, 'm');
      type.expression = text;
    } catch (error) {
      this.problem(line, `'content' of type '${type.id}' is no valid expression: ${firstLine(error)}`);
    }
  }

  // A word as short as py, js or c++ lies within two edits of an id that means another language, so it gets the list alone.
  private readLanguage({ line, value }: Field, type: TypeDef): void {
    const what = `'language' of type '${type.id}'`;
    const text = this.nodes.string(value, line, what);
    if (text === null) return;
    if (LANGUAGES.includes(text)) type.language = text;
    else this.nodes.unknownValue(line, `${what} is '${text}'${text.length < 4 ? '' : nearPart(text, LANGUAGES)}; it takes ${LANGUAGES.join(', ')}`, text);
  }

  // Each id once, in the order given; every mention is noted, so each one that names nothing is told at its own line.
  private names({ key, line, value }: Field, owner: string, noted: Named[]): string[] | null {
    const items = this.nodes.strings(value, line, `'${key}' of type '${owner}'`);
    if (items === null) return null;
    for (const { text, line: itemLine } of items) noted.push({ owner, id: text, line: itemLine });
    return [...new Set(items.map(({ text }) => text))];
  }
}
