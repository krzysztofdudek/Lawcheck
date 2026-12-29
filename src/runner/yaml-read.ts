export interface YamlRead {
  data: unknown;
  error: { message: string; line: number | null } | null;
}

interface MapOfDocument {
  items: { key: unknown }[];
}

// What is used of the library, which the runner does not import: the tool names its file.
export interface Yaml {
  LineCounter: new () => { linePos(offset: number): { line: number } };
  parseDocument(text: string, options: object): { errors: { message: string; pos: [number, number] }[]; toJS(): unknown };
  visit(document: unknown, visitor: { Map(key: unknown, map: MapOfDocument): void }): void;
  isScalar(node: unknown): node is { value: unknown; range?: number[] };
}

// The library compares each key of a mapping with every other, which takes minutes for some tens of thousands, so the keys are looked up here, equal as the library holds them: two scalars of one value, and .nan equals nothing.
function repeatedKey({ visit, isScalar }: Yaml, document: unknown): number | null {
  let first: number | null = null;
  visit(document, {
    Map(_, map) {
      const seen = new Set<unknown>();
      for (const { key } of map.items) {
        if (!isScalar(key)) continue;
        const { value } = key;
        if (seen.has(value)) first = Math.min(first ?? Infinity, key.range?.[0] ?? 0);
        else if (!Number.isNaN(value)) seen.add(value);
      }
    },
  });
  return first;
}

// A text that is no YAML is an answer the rule can handle, so nothing here throws for it.
export function readWith(library: Yaml, text: string): YamlRead {
  try {
    const lineCounter = new library.LineCounter();
    const document = library.parseDocument(text, { lineCounter, prettyErrors: false, logLevel: 'error', uniqueKeys: false });
    const [problem] = document.errors;
    const repeated = repeatedKey(library, document);
    const isRepeat = repeated !== null && (problem === undefined || repeated < problem.pos[0]);
    const at = isRepeat ? repeated : problem?.pos[0];
    if (at !== undefined) {
      const message = isRepeat || problem === undefined ? 'Map keys must be unique' : problem.message;
      return { data: null, error: { message, line: lineCounter.linePos(at).line } };
    }
    return { data: document.toJS(), error: null };
  } catch (error) {
    // Too many aliases, or nesting past the stack.
    return { data: null, error: { message: error instanceof Error ? error.message : String(error), line: null } };
  }
}
