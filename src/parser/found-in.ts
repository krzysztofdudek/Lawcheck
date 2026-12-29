import type { CsharpExtract, DetectedDep, extractCsharpRefs, extractorForLanguage, ParsedFile } from '@chrisdudek/runes/relations';
import type { FlatTree } from '../protocol/flat-tree.js';
import type { Declared, ParseJob, Wanted } from '../protocol/parse-thread.js';
import { flatten } from './tree.js';

export interface Extractors {
  extractorForLanguage: typeof extractorForLanguage;
  extractCsharpRefs: typeof extractCsharpRefs;
}

export type Asked = Pick<Wanted, 'uses' | 'declarations'>;

// The uses of one file as its text gives them, before any is resolved, as data that can cross from one thread to another. Those of C# wait for the global usings of its project.
export type UsesInFile = { detected: DetectedDep[]; csharp: null } | { detected: null; csharp: CsharpExtract };

// What one parse gives. A tree is null when it was not asked for or the parser failed; failed says why names or uses that were asked for did not come.
export interface Parts {
  tree: FlatTree | null;
  names?: Declared;
  uses?: UsesInFile;
  failed?: string;
  // The parser reached the 2 GiB its WebAssembly memory can hold. It is of no use after that, for any file.
  parserFull?: true;
  // A trap left the parser damaged without running out of memory. It is of no use after that either.
  parserBroke?: true;
}

interface ParsingHost {
  withParsedFile<T>(path: string, content: string, take: (tree: ParsedFile['tree']) => T, language?: string): Promise<T>;
  newParser: NonNullable<ParsedFile['newParser']>;
}

// Puts the names in before it looks for the uses, so a file whose uses the reader fails on still gives its names to the files that use it.
function find(by: Extractors, parsed: ParsedFile, { uses, declarations }: Asked, parts: Parts): void {
  const extractor = by.extractorForLanguage(parsed.language);
  if (extractor === undefined) throw new Error(`no extractor for ${parsed.language}`);
  const keys = declarations ? [...extractor.declarations(parsed)].map(({ symbolKey }) => symbolKey) : [];
  if (parsed.language !== 'csharp') {
    if (declarations) parts.names = { keys, csharp: null };
    if (uses) parts.uses = { detected: extractor.uses(parsed), csharp: null };
    return;
  }
  const extract = by.extractCsharpRefs(parsed);
  const { globalPrefixes, globalAliases, globalStatics } = extract.scope;
  if (declarations) parts.names = { keys, csharp: { globalPrefixes, globalAliases: [...globalAliases.entries()], globalStatics } };
  if (uses) parts.uses = { detected: null, csharp: extract };
}

// Runes gives one code to a runtime that is of no use any more: after an abort, which is how it ends at the limit of its memory, and after a trap that left it damaged, whose cause is no abort.
function parserEnd(error: unknown): Pick<Parts, 'parserFull' | 'parserBroke'> {
  if (!(error instanceof Error && Reflect.get(error, 'code') === 'ERUNTIMEABORTED')) return {};
  const { cause } = error;
  return cause instanceof Error && !cause.message.startsWith('Aborted(') ? { parserBroke: true } : { parserFull: true };
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// A reader that fails on a file takes nothing from its tree, which the rules still get.
export async function partsIn(host: ParsingHost, by: Extractors, job: Omit<ParseJob, 'id'>): Promise<Parts> {
  const { path, content, language: beside, tree: isTreeAsked, wanted } = job;
  const take = (tree: ParsedFile['tree']): Parts => {
    const parts: Parts = { tree: isTreeAsked ? flatten(tree) : null };
    if (wanted === undefined) return parts;
    const { file, language, ...asked } = wanted;
    try {
      find(by, { path: file, content, tree, language, newParser: host.newParser }, asked, parts);
    } catch (error) {
      parts.failed = reason(error);
    }
    return parts;
  };
  try {
    return await host.withParsedFile(path, content, take, beside);
  } catch (error) {
    return { tree: null, failed: reason(error), ...parserEnd(error) };
  }
}
