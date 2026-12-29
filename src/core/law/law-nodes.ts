import { isMap, isScalar, isSeq, Scalar } from 'yaml';
import type { Node as YamlNode, Pair, YAMLMap } from 'yaml';
import { patternProblem } from './glob.js';
import type { ContextItem, LawProblem, Unknown } from './law.js';
import { kindOf, unknownKey } from './nodes.js';
import type { YamlNodes } from './nodes.js';

export interface Field {
  key: string;
  line: number;
  value: YamlNode | null;
}

export interface PatternList {
  what: string;
  owner: string;
  mayBeEmpty: boolean;
}

export class LawNodes {
  readonly problems: LawProblem[] = [];
  readonly unknowns: Unknown[] = [];
  private readonly reportedKeys = new Set<Pair>();

  constructor(private readonly nodes: YamlNodes) {}

  top(): YAMLMap | null {
    const top = this.nodes.top();
    if (top === null || (isScalar(top) && (top.value === null || top.value === ''))) {
      this.problem(1, 'the law is empty');
      return null;
    }
    if (isMap(top)) return top;
    this.problem(this.nodes.lineOf(top), 'the law is not a mapping');
    return null;
  }

  field(pair: Pair): Field {
    const { text, problem } = this.nodes.key(pair);
    const line = this.nodes.lineOf(pair.key);
    if (problem !== null && !this.reportedKeys.has(pair)) {
      this.reportedKeys.add(pair);
      this.problem(line, problem);
    }
    return { key: text, line, value: this.nodes.resolve(pair.value) };
  }

  problem(line: number, message: string): void {
    this.problems.push({ line, message });
  }

  unknown({ key, line }: Field, known: string[], where: string): void {
    this.unknownValue(line, unknownKey(key, known, where), key);
  }

  unknownValue(line: number, message: string, unknown: string): void {
    this.problem(line, message);
    this.unknowns.push({ line, name: unknown });
  }

  mapping(value: YamlNode | null, line: number, what: string): value is YAMLMap {
    if (isMap(value)) return true;
    this.problem(line, `${what} takes a mapping, not ${kindOf(value)}`);
    return false;
  }

  string(value: YamlNode | null, line: number, what: string): string | null {
    if (isScalar(value) && typeof value.value === 'string') return value.value;
    this.problem(line, `${what} takes a string, not ${kindOf(value)}`);
    return null;
  }

  line(value: YamlNode | null, line: number, what: string): string | null {
    const text = this.string(value, line, what);
    if (text === null) return null;
    if (text.trim() === '') {
      this.problem(line, `${what} is empty`);
      return null;
    }
    if (/[\r\n]/.test(text)) {
      const block = isScalar(value) && (value.type === Scalar.BLOCK_FOLDED || value.type === Scalar.BLOCK_LITERAL);
      const kept = block && !/[\r\n]/.test(text.replace(/\r?\n$/, ''));
      this.problem(line, kept ? `${what} holds the line break that ends a block scalar; write the text on one line, or start the block with >- so that the break is dropped` : `${what} holds a line break`);
      return null;
    }
    return text;
  }

  paths(value: YamlNode | null, line: number, what: string): ContextItem[] | null {
    const items = isSeq(value) ? value.items.map((item) => this.nodes.resolve(item)) : null;
    if (items === null || items.some((node) => !(isScalar(node) && typeof node.value === 'string'))) {
      this.problem(line, `${what} takes a sequence of paths, not ${isSeq(value) ? 'a sequence with an item that is no string' : kindOf(value)}`);
      return null;
    }
    return items.map((node) => ({ path: (node as { value: string }).value, line: this.nodes.lineOf(node) }));
  }

  strings(value: YamlNode | null, line: number, what: string): { text: string; line: number }[] | null {
    if (!isSeq(value)) {
      this.problem(line, `${what} takes a sequence of strings, not ${kindOf(value)}`);
      return null;
    }
    const out: { text: string; line: number }[] = [];
    let valid = true;
    for (const item of value.items) {
      const node = this.nodes.resolve(item);
      const itemLine = node ? this.nodes.lineOf(node) : line;
      if (isScalar(node) && typeof node.value === 'string') out.push({ text: node.value, line: itemLine });
      else {
        valid = false;
        this.problem(itemLine, `${what} takes a sequence of strings, and one item is ${kindOf(node)}`);
      }
    }
    return valid ? out : null;
  }

  patterns(value: YamlNode | null, line: number, { what, owner, mayBeEmpty }: PatternList): string[] | null {
    const patterns = this.strings(value, line, what);
    if (patterns === null) return null;
    let valid = true;
    for (const { text, line: itemLine } of patterns) {
      const problem = patternProblem(text);
      if (problem === null) continue;
      valid = false;
      this.problem(itemLine, `the pattern '${text}' of ${owner} ${problem}`);
    }
    if (!(mayBeEmpty && patterns.length === 0) && patterns.every(({ text }) => text.startsWith('!'))) {
      valid = false;
      this.problem(line, `${what} holds no pattern without '!'`);
    }
    return valid ? patterns.map(({ text }) => text) : null;
  }
}
