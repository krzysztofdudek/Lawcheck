import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { LOCAL } from '../../core/report/paths.js';
import { groupOf } from './choose-reader.js';
import type { Parse } from './parse-plan.js';
import type { Host, Runes } from './runes.js';

export type GlobalFacts = { globalPrefixes: string[]; globalAliases: [string, string][]; globalStatics: string[] };

export interface Declared {
  keys: string[];
  csharp: GlobalFacts | null;
}

export interface Entry {
  group: string;
  key: string;
}

interface CacheOf {
  root: string;
  files: string[];
  host: Host;
  runes: Runes;
  writes: boolean;
}

const READERS = `${LOCAL}/readers`;
const PACK_FORMAT = 'lawcheck-readers/1';
// The pack of guava, 3,267 files of Java and Kotlin, holds 0.7 MB, so the bound leaves room for some 300,000 files; a pack of 420 MB ended a run with memory-too-large.
const PACK_BYTES = 64 * 1024 * 1024;

function areStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function arePairs(value: unknown): value is [string, string][] {
  return Array.isArray(value) && value.every((pair) => areStrings(pair) && pair.length === 2);
}

function factsOf(value: unknown): GlobalFacts | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [globalPrefixes, globalAliases, globalStatics] = value as unknown[];
  if (!areStrings(globalPrefixes) || !arePairs(globalAliases) || !areStrings(globalStatics)) return null;
  return { globalPrefixes, globalAliases, globalStatics };
}

function declaredOf(value: unknown): Declared | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [keys, facts] = value as unknown[];
  if (!areStrings(keys)) return null;
  if (facts === null) return { keys, csharp: null };
  const csharp = factsOf(facts);
  return csharp === null ? null : { keys, csharp };
}

function packed({ keys, csharp }: Declared): unknown {
  return [keys, csharp === null ? null : [csharp.globalPrefixes, csharp.globalAliases, csharp.globalStatics]];
}

function packHeader(body: string): string {
  return `${PACK_FORMAT} ${createHash('sha256').update(body, 'utf8').digest('hex')}`;
}

function declarationsIn(text: string): Map<string, Declared> {
  const out = new Map<string, Declared>();
  const end = text.indexOf('\n');
  if (end < 0 || text.slice(0, end) !== packHeader(text.slice(end + 1))) return out;
  const body = JSON.parse(text.slice(end + 1)) as unknown;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return out;
  for (const [key, value] of Object.entries(body)) {
    const declared = declaredOf(value);
    if (declared === null) return new Map();
    out.set(key, declared);
  }
  return out;
}

function isTrusted(root: string, files: string[]): boolean {
  // A file system that ignores case shows the files git lists under .lawcheck/.LOCAL at .lawcheck/.local.
  if (files.some((path) => path.toLowerCase() === LOCAL || path.toLowerCase().startsWith(`${LOCAL}/`))) return false;
  const top = posix.dirname(LOCAL);
  try {
    for (const dir of [top, LOCAL, READERS]) {
      const stat = lstatSync(join(root, dir), { throwIfNoEntry: false });
      if (stat === undefined) return dir !== top;
      if (!stat.isDirectory() || lstatSync(join(root, dir, '.git'), { throwIfNoEntry: false }) !== undefined) return false;
    }
    return true;
  } catch {
    // The cache only saves time, and a folder this run cannot inspect could hold declarations someone else wrote.
    return false;
  }
}

// The cache of what each file of a group declares, one pack per group in .lawcheck/.local/readers. A pack is trusted only where git lists nothing under .lawcheck/.local and no folder on its way is a link or another repository, so no commit can plant one; an entry is found by a hash of everything its parse depends on, so a stale or foreign entry is never found. Any fault in reading or writing a pack only costs the parse.
export class DeclaredCache {
  private readonly dir: string;
  private readonly loaded = new Map<string, Map<string, Declared>>();
  private readonly kept = new Map<string, Map<string, Declared>>();
  private readonly missed = new Set<string>();
  private readonly prefixes = new Map<string, string | null>();

  private constructor(private readonly of: CacheOf) {
    this.dir = join(of.root, READERS);
  }

  static open(of: CacheOf): DeclaredCache | null {
    return of.host.grammarDigestForLanguage !== undefined && isTrusted(of.root, of.files) ? new DeclaredCache(of) : null;
  }

  entryOf({ path, view, declarations }: Parse): Entry | null {
    const group = groupOf(view.language);
    if (!declarations || group === undefined) return null;
    let prefix = this.prefixes.get(view.language);
    if (prefix === undefined) this.prefixes.set(view.language, (prefix = this.prefixOf(view.language)));
    if (prefix === null) return null;
    const hash = createHash('sha256').update(prefix, 'utf8').update('\0').update(path, 'utf8').update('\0');
    return { group, key: hash.update(view.content, 'utf8').digest('hex') };
  }

  private prefixOf(language: string): string | null {
    const { host, runes } = this.of;
    try {
      const digest = host.grammarDigestForLanguage!(language);
      const extractor = runes.extractorForLanguage(language);
      if (digest === undefined || extractor === undefined) return null;
      return JSON.stringify([PACK_FORMAT, runes.identity(), extractor.rev, digest, language]);
    } catch {
      // The cache only saves time, so a grammar that cannot be named costs a fresh read, never a wrong answer.
      return null;
    }
  }

  get(entry: Entry): Declared | undefined {
    const found = this.pack(entry.group).get(entry.key);
    if (found !== undefined) this.keep(entry, found);
    return found;
  }

  put(entry: Entry, declared: Declared): void {
    if (!this.pack(entry.group).has(entry.key)) this.missed.add(entry.group);
    this.keep(entry, declared);
  }

  private pack(group: string): Map<string, Declared> {
    let pack = this.loaded.get(group);
    if (pack === undefined) this.loaded.set(group, (pack = this.read(group)));
    return pack;
  }

  private keep({ group, key }: Entry, declared: Declared): void {
    let kept = this.kept.get(group);
    if (kept === undefined) this.kept.set(group, (kept = new Map()));
    kept.set(key, declared);
  }

  private read(group: string): Map<string, Declared> {
    try {
      const path = join(this.dir, group);
      const stat = lstatSync(path);
      return stat.isFile() && stat.size <= PACK_BYTES ? declarationsIn(readFileSync(path, 'utf8')) : new Map();
    } catch {
      // The cache only saves time, so a pack that is gone or broken costs a fresh read, never a wrong answer.
      return new Map();
    }
  }

  // A run that read every file keeps only its own entries, so a pack holds at most one entry for each file of its group; a run a reader failure stopped keeps the entries it did not reach as well.
  write(complete: boolean): void {
    if (!this.of.writes) return;
    for (const [group, kept] of this.kept) {
      const loaded = this.loaded.get(group) ?? new Map<string, Declared>();
      if (!this.missed.has(group) && (!complete || kept.size === loaded.size)) continue;
      const entries = complete ? kept : new Map([...loaded, ...kept]);
      const body = JSON.stringify(Object.fromEntries([...entries].map(([key, declared]) => [key, packed(declared)])));
      this.save(group, `${packHeader(body)}\n${body}`);
    }
  }

  private save(group: string, text: string): void {
    const path = join(this.dir, group);
    const temporary = join(this.dir, `.${group}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      mkdirSync(this.dir, { recursive: true });
      const ignore = join(this.of.root, LOCAL, '.gitignore');
      if (lstatSync(ignore, { throwIfNoEntry: false }) === undefined) writeFileSync(ignore, '*\n');
      const existing = lstatSync(path, { throwIfNoEntry: false });
      if (existing !== undefined && !existing.isFile()) return;
      writeFileSync(temporary, text);
      renameSync(temporary, path);
    } catch {
      // The cache only saves time, so a pack that cannot be written costs the next run a fresh read, never a wrong answer.
      try {
        rmSync(temporary, { force: true });
      } catch {
        // A folder that refuses this removal refused the write too; the next run's pack replaces nothing of it.
      }
    }
  }
}
