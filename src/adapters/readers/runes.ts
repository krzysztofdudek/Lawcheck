import { fileSha256 } from '@chrisdudek/runes/ast';
import {
  assembleCsharpCandidates,
  buildCsharpProjectScopes,
  buildCsharpReachability,
  extractCsharpRefs,
  extractorForLanguage,
  makeResolvePathToFile,
  makeResolver,
  version as runesVersion,
} from '@chrisdudek/runes/relations';
import type { ParsedFile } from '@chrisdudek/runes/relations';
import { parserHost } from '../../parser/tree.js';
import { treeSitterWasm, version as lawcheckVersion } from '../own-files/package.js';

export interface Host {
  getParser(extension: string): Promise<unknown>;
  withParsedFile<T>(filePath: string, content: string, fn: (tree: ParsedFile['tree']) => T | Promise<T>, language?: string): Promise<T>;
  newParser(): ReturnType<NonNullable<ParsedFile['newParser']>>;
  grammarDigestForLanguage?(language: string): string | undefined;
}

export interface Runes {
  createHost(grammarDir: string): Host;
  extractorForLanguage: typeof extractorForLanguage;
  extractCsharpRefs: typeof extractCsharpRefs;
  assembleCsharpCandidates: typeof assembleCsharpCandidates;
  buildCsharpProjectScopes: typeof buildCsharpProjectScopes;
  buildCsharpReachability: typeof buildCsharpReachability;
  makeResolver: typeof makeResolver;
  makeResolvePathToFile: typeof makeResolvePathToFile;
  identity(): string;
}

export const RUNES: Runes = {
  createHost: (grammarDir) => parserHost(grammarDir, () => fileSha256(treeSitterWasm())),
  extractorForLanguage,
  extractCsharpRefs,
  assembleCsharpCandidates,
  buildCsharpProjectScopes,
  buildCsharpReachability,
  makeResolver,
  makeResolvePathToFile,
  identity: () => JSON.stringify([lawcheckVersion(), runesVersion]),
};
