import { isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument, visit } from 'yaml';
import type { Document, Node as YamlNode, Pair } from 'yaml';
import { nearPart } from '../text/near.js';

interface YamlError {
  pos: number;
  message: string;
  // Set for an error whose message stands alone, with no word about the file not parsing.
  whole?: boolean;
}

// The YAML library finds a repeated key by comparing it with every key before it, which takes minutes for a law of 200,000 rules; a map finds the same keys in one pass.
export function parseUnique(text: string, counter: LineCounter): { doc: Document; errors: YamlError[] } {
  const doc = parseDocument(text, { lineCounter: counter, prettyErrors: false, uniqueKeys: false });
  const errors: YamlError[] = doc.errors.map((error) => ({ pos: error.pos[0], message: error.message }));
  visit(doc, {
    Map(_, map) {
      const seen = new Map<unknown, number>();
      for (const pair of map.items) {
        if (!isScalar(pair.key)) continue;
        const pos = pair.key.range?.[0] ?? 0;
        const first = seen.get(pair.key.value);
        if (first === undefined) seen.set(pair.key.value, pos);
        else errors.push({ pos, message: `the key '${String(pair.key.value)}' stands twice, first on line ${counter.linePos(first).line}; keep one of the two`, whole: true });
      }
    },
  });
  errors.sort((a, b) => a.pos - b.pos);
  return { doc, errors };
}

export class YamlNodes {
  constructor(
    private readonly doc: Document,
    private readonly counter: LineCounter,
  ) {}

  top(): YamlNode | null {
    return this.resolve(this.doc.contents);
  }

  resolve(node: unknown): YamlNode | null {
    let current = node;
    for (let depth = 0; isAlias(current) && depth < 100; depth++) current = current.resolve(this.doc) ?? null;
    return (current ?? null) as YamlNode | null;
  }

  lineOf(node: unknown): number {
    const range = (node as { range?: [number, number, number] } | null)?.range;
    return range ? this.counter.linePos(range[0]).line : 1;
  }

  key(pair: Pair): { text: string; problem: string | null } {
    const key = this.resolve(pair.key);
    if (isScalar(key) && typeof key.value === 'string') return { text: key.value, problem: null };
    const text = isScalar(key) ? (key.source ?? String(key.value)) : String(key);
    return { text, problem: `the key '${text}' is no string; write it in quotes` };
  }
}

export function unknownKey(key: string, known: string[], where: string): string {
  return `unknown key '${key}' ${where}${nearPart(key, known)}`;
}

export function kindOf(value: YamlNode | null): string {
  if (value === null) return 'nothing';
  if (isMap(value)) return 'a mapping';
  if (isSeq(value)) return 'a sequence';
  if (isScalar(value)) {
    const v = value.value;
    if (v === null) return 'nothing';
    if (typeof v === 'string') return 'a string';
    if (typeof v === 'number' || typeof v === 'bigint') return 'a number';
    if (typeof v === 'boolean') return 'a boolean';
  }
  return 'another kind of value';
}
