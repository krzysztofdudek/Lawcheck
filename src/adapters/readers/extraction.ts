import { SymbolTable } from '@chrisdudek/runes/relations';
import type { CsharpExtract, DetectedDep, ParsedFile } from '@chrisdudek/runes/relations';
import { USES_FILE_BYTES } from '../../core/report/limits.js';
import { comparePaths } from '../../core/text/order.js';
import type { StepRecord } from '../machine/step-record.js';
import { languageBesideEnding } from './choose-reader.js';
import type { Declared, DeclaredCache, Entry, GlobalFacts } from './declared-cache.js';
import { loadGrammar } from './grammars.js';
import type { Parse } from './parse-plan.js';
import type { Host, Runes } from './runes.js';
import { readerFailure, ReadStopped } from './unreadable.js';
import type { Skipped } from '../../core/doors/readers.js';

interface With {
  runes: Runes;
  host: Host;
  cache: DeclaredCache | null;
  record: StepRecord;
  // The end of a step's name, which says who asked for the read.
  asked: string;
}

export class Extraction {
  readonly symbolTable = new SymbolTable();
  readonly detected = new Map<string, DetectedDep[]>();
  readonly csharp = new Map<string, CsharpExtract>();
  readonly globals = new Map<string, GlobalFacts>();
  readonly skipped: Skipped[] = [];
  private readonly loaded = new Set<string>();

  constructor(private readonly by: With) {}

  async read(parses: Iterable<Parse>): Promise<void> {
    const { cache, record, asked } = this.by;
    try {
      for (const parse of [...parses].sort((a, b) => comparePaths(a.path, b.path))) await this.readOne(parse);
    } catch (error) {
      cache?.write(false);
      throw error;
    }
    // From here no file is parsed, so the memory the run gains belongs to no file, and a file found in the cache must not change which file the last parse leaves named.
    record.step(`resolving the uses${asked}`);
    cache?.write(true);
  }

  private async readOne(planned: Parse): Promise<void> {
    const { host, cache, record, asked } = this.by;
    const { path, uses } = planned;
    const what = uses ? `reading the uses of ${path}${asked}` : `reading what ${path} declares${asked}`;
    record.step(what);
    // Each look at the view of a planned file can read the disk again, so what follows takes this copy.
    const parse = { ...planned };
    const { view } = parse;
    const bytes = Buffer.byteLength(view.content, 'utf8');
    if (bytes > USES_FILE_BYTES) {
      this.skipped.push({ path, bytes, uses });
      return;
    }
    const entry = cache?.entryOf(parse) ?? null;
    const known = entry === null || uses ? undefined : cache!.get(entry);
    if (known !== undefined) return this.takeKnown(parse, known);
    await this.load(view.language);
    // The step names its file only from here, so the memory it may add counts from the parse and not from the grammar loaded before it.
    record.step(what, path);
    try {
      await host.withParsedFile(view.parsePath, view.content, (tree) => this.take(parse, tree, entry), languageBesideEnding(view));
    } catch (error) {
      throw readerFailure(view.language, path, error);
    }
  }

  private takeKnown(parse: Parse, known: Declared): void {
    const { symbolTable } = this;
    const { language } = parse.view;
    for (const symbolKey of known.keys) symbolTable.declare(language, symbolKey, parse.path);
    if (known.csharp !== null) this.globals.set(parse.path, known.csharp);
  }

  private async load(language: string): Promise<void> {
    if (this.loaded.has(language)) return;
    const failed = await loadGrammar(this.by.host, language);
    if (failed !== null) throw new ReadStopped(failed);
    this.loaded.add(language);
  }

  private take(parse: Parse, tree: ParsedFile['tree'], entry: Entry | null): void {
    const { runes, host, cache } = this.by;
    const { path, view, uses } = parse;
    const { language, content } = view;
    const parsed: ParsedFile = { path, content, tree, language, newParser: host.newParser };
    const extractor = runes.extractorForLanguage(language);
    if (extractor === undefined) throw new Error(`no extractor for ${language}`);
    const keys = parse.declarations ? [...extractor.declarations(parsed)].map(({ symbolKey }) => symbolKey) : [];
    for (const symbolKey of keys) this.symbolTable.declare(language, symbolKey, path);
    const csharp = language === 'csharp' ? this.takeCsharp(parsed, uses) : null;
    if (csharp === null && uses) this.detected.set(path, extractor.uses(parsed));
    if (entry !== null) cache!.put(entry, { keys, csharp });
  }

  private takeCsharp(parsed: ParsedFile, uses: boolean): GlobalFacts {
    const extract = this.by.runes.extractCsharpRefs(parsed);
    const { globalPrefixes, globalAliases, globalStatics } = extract.scope;
    const facts = { globalPrefixes, globalAliases: [...globalAliases.entries()], globalStatics };
    this.globals.set(parsed.path, facts);
    if (uses) this.csharp.set(parsed.path, extract);
    return facts;
  }
}
