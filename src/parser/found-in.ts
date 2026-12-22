import type { CsharpExtract, DetectedDep, extractCsharpRefs, extractorForLanguage, ParsedFile } from '@chrisdudek/runes/relations';

export type GlobalFacts = { globalPrefixes: string[]; globalAliases: [string, string][]; globalStatics: string[] };

export interface Extractors {
  extractorForLanguage: typeof extractorForLanguage;
  extractCsharpRefs: typeof extractCsharpRefs;
}

export interface Asked {
  uses: boolean;
  declarations: boolean;
}

// What one file declares and uses, as data that can cross from one thread to another.
export interface FoundInFile {
  keys: string[];
  globals: GlobalFacts | null;
  detected: DetectedDep[] | null;
  csharp: CsharpExtract | null;
}

export function foundIn(by: Extractors, parsed: ParsedFile, { uses, declarations }: Asked): FoundInFile {
  const extractor = by.extractorForLanguage(parsed.language);
  if (extractor === undefined) throw new Error(`no extractor for ${parsed.language}`);
  const keys = declarations ? [...extractor.declarations(parsed)].map(({ symbolKey }) => symbolKey) : [];
  if (parsed.language !== 'csharp') return { keys, globals: null, detected: uses ? extractor.uses(parsed) : null, csharp: null };
  const extract = by.extractCsharpRefs(parsed);
  const { globalPrefixes, globalAliases, globalStatics } = extract.scope;
  const globals = { globalPrefixes, globalAliases: [...globalAliases.entries()], globalStatics };
  return { keys, globals, detected: null, csharp: uses ? extract : null };
}
