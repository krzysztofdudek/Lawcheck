import { deserialize } from 'node:v8';
import type { ScriptView } from '../../core/doors/readers.js';
import type { Asked, UsesInFile } from '../../parser/found-in.js';
import type { FlatTree } from '../../protocol/flat-tree.js';
import type { Declared, Wanted } from '../../protocol/parse-thread.js';
import { groupOf } from './choose-reader.js';
import { ALONE } from './parse-pool.js';

// What a parse gave, in the command or, with the uses as bytes, in a thread.
export interface Given {
  tree: FlatTree | null;
  names?: Declared;
  uses?: UsesInFile | Uint8Array;
  failed?: string;
}

export type Found = Omit<Given, 'tree'>;

export function foundOf({ tree: _, ...found }: Given): Found {
  return found;
}

export function usesIn(uses: UsesInFile | Uint8Array): UsesInFile {
  return uses instanceof Uint8Array ? (deserialize(uses) as UsesInFile) : uses;
}

interface Held {
  content: string;
  asked: Asked;
  // Null when the pool gave the file up.
  answer: Promise<Found | null>;
}

// What the parses of a portion found beside the trees, held until the uses of each file are resolved. A file whose uses the run will read gives them with its tree, so it is parsed once for both. Each answer stands for one text of its file.
export class Founds {
  private readonly held = new Map<string, Held>();
  private expected = new Set<string>();

  constructor(private readonly isKnown: (group: string) => boolean) {}

  expect(paths: string[]): void {
    this.expected = new Set(paths);
  }

  // Undefined where the run reads no uses of the file, or holds them for this text already, so the parse of the tree takes nothing else along.
  wantedBeside(file: string, { language, content }: ScriptView): Wanted | undefined {
    if (!this.expected.has(file)) return undefined;
    const group = groupOf(language);
    const asked = { uses: true, declarations: group !== undefined && !this.isKnown(group) };
    return this.get(file, content, asked) === null ? { file, language, ...asked } : undefined;
  }

  get(file: string, content: string, { uses, declarations }: Asked): Held['answer'] | null {
    const held = this.held.get(file);
    if (held === undefined || held.content !== content) return null;
    return (held.asked.uses || !uses) && (held.asked.declarations || !declarations) ? held.answer : null;
  }

  hold({ file, uses, declarations }: Wanted, content: string, given: Promise<Given | typeof ALONE>): Held['answer'] {
    // A parse that ends the run ends it for the one who waits for the parse itself.
    const answer = given.then((one) => (one === ALONE ? null : foundOf(one)), () => null);
    this.held.set(file, { content, asked: { uses, declarations }, answer });
    return answer;
  }

  // The pool gave up the parse of this answer. What another parse of the file found stays.
  giveUp(file: string, answer: Held['answer']): void {
    if (this.held.get(file)?.answer === answer) this.held.delete(file);
  }

  // The uses of the file are resolved, so a later parse for its tree need not find them again.
  taken(file: string): void {
    this.held.delete(file);
    this.expected.delete(file);
  }

  letGo(): void {
    this.held.clear();
    this.expected.clear();
  }
}
