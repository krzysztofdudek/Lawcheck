import { createRequire } from 'node:module';
import { absorbLoad } from './trace.js';

export interface YamlRead {
  data: unknown;
  error: { message: string; line: number | null } | null;
}

// What is used of the library, which the runner does not import: the tool names its file.
interface Yaml {
  LineCounter: new () => { linePos(offset: number): { line: number } };
  parseDocument(text: string, options: object): { errors: { message: string; pos: [number, number] }[]; toJS(): unknown };
}

function isYaml(loaded: unknown): loaded is Yaml {
  return typeof loaded === 'object' && loaded !== null && 'LineCounter' in loaded && 'parseDocument' in loaded;
}

let library: Yaml | null = null;

// Loaded at the first read, because most rules read none. The tool names the file, since under the permission model a runner cannot look for a package.
function yaml(): Yaml {
  if (library === null) {
    const file = process.argv[2] ?? '';
    const loaded: unknown = absorbLoad(() => createRequire(file)(file));
    if (!isYaml(loaded)) throw new Error('the YAML library of Lawcheck does not load');
    library = loaded;
  }
  return library;
}

// A text that is no YAML is an answer the rule can handle, so nothing here throws for it.
export function readYaml(text: unknown): YamlRead {
  if (typeof text !== 'string') throw new TypeError('readYaml takes a text');
  const { LineCounter, parseDocument } = yaml();
  try {
    const lineCounter = new LineCounter();
    const document = parseDocument(text, { lineCounter, prettyErrors: false, logLevel: 'error' });
    const [problem] = document.errors;
    if (problem !== undefined) return { data: null, error: { message: problem.message, line: lineCounter.linePos(problem.pos[0]).line } };
    return { data: document.toJS(), error: null };
  } catch (error) {
    // Too many aliases, or nesting past the stack.
    return { data: null, error: { message: error instanceof Error ? error.message : String(error), line: null } };
  }
}
