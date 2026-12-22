import { SymbolTable } from '@chrisdudek/runes/relations';
import type { GlobalFacts } from '../../parser/found-in.js';
import type { Declared } from './declared-cache.js';
import type { Extraction } from './extraction.js';

export interface DeclaredIn extends Declared {
  path: string;
  language: string;
}

// What the files of the name-binding groups declare. A use of such a language names a type and no file, so the names of a group are read once, at the first use that needs them, and kept for the whole run.
export class RunNames {
  readonly symbolTable = new SymbolTable();
  readonly globals = new Map<string, GlobalFacts>();
  readonly groups = new Set<string>();

  // Taken only from a read that reached every file of these groups, so a read that failed leaves no half of a group behind.
  take(groups: Iterable<string>, { declared }: Extraction): void {
    for (const group of groups) this.groups.add(group);
    // A name cut from a text keeps the whole text in memory, so the names are copied.
    for (const { path, language, keys, csharp } of structuredClone(declared)) {
      for (const symbolKey of keys) this.symbolTable.declare(language, symbolKey, path);
      if (csharp !== null) this.globals.set(path, csharp);
    }
  }
}
