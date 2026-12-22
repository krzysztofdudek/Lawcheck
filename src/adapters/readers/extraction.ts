import type { CsharpExtract, DetectedDep, ParsedFile } from '@chrisdudek/runes/relations';
import { isLarge } from '../../core/report/limits.js';
import { Stop } from '../../core/report/errors.js';
import { comparePaths } from '../../core/text/order.js';
import { foundIn } from '../../parser/found-in.js';
import type { FoundInFile } from '../../parser/found-in.js';
import type { StepRecord } from '../machine/step-record.js';
import { languageBesideEnding } from './choose-reader.js';
import type { Declared, DeclaredCache, Entry } from './declared-cache.js';
import { loadGrammar } from './grammars.js';
import type { OwnThread } from './own-thread.js';
import type { Parse } from './parse-plan.js';
import type { Host, Runes } from './runes.js';
import { readerFailure, ReadStopped } from './unreadable.js';
import type { DeclaredIn } from './run-names.js';

interface With {
  runes: Runes;
  host: Host;
  cache: DeclaredCache | null;
  record: StepRecord;
  // Reads the large files, unless the readers cannot cross to a thread.
  own: OwnThread | null;
  // The end of a step's name, which says who asked for the read.
  asked: string;
}

// The large file whose uses are read, which has a portion of its own.
function largeOf(parses: Parse[]): string {
  // The view of a file read only for its names reads the disk, so it is not looked at.
  return parses.find((parse) => parse.uses && isLarge(parse.view.content))?.path ?? '';
}

export class Extraction {
  readonly declared: DeclaredIn[] = [];
  readonly detected = new Map<string, DetectedDep[]>();
  readonly csharp = new Map<string, CsharpExtract>();
  private readonly loaded = new Set<string>();

  constructor(private readonly by: With) {}

  async read(parses: Parse[]): Promise<void> {
    const { cache, record, asked } = this.by;
    try {
      for (const parse of [...parses].sort((a, b) => comparePaths(a.path, b.path))) await this.readOne(parse);
    } catch (error) {
      cache?.write(false);
      throw error;
    }
    // From here no file is parsed, so the memory the run gains belongs to no file but a large one, which is read alone, and a file found in the cache must not change which file the last parse leaves named.
    record.step(`resolving the uses${asked}`, largeOf(parses));
    cache?.write(true);
  }

  private async readOne(planned: Parse): Promise<void> {
    const { cache, record, asked } = this.by;
    const { path, uses } = planned;
    const what = uses ? `reading the uses of ${path}${asked}` : `reading what ${path} declares${asked}`;
    record.step(what);
    // Each look at the view of a planned file can read the disk again, so what follows takes this copy.
    const parse = { ...planned };
    const { view } = parse;
    const entry = cache?.entryOf(parse) ?? null;
    const known = entry === null || uses ? undefined : cache!.get(entry);
    if (known !== undefined) return this.takeKnown(parse, known);
    await this.load(view.language);
    // The step names its file only from here, so the memory it may add counts from the parse and not from the grammar loaded before it.
    record.step(what, path);
    try {
      this.take(parse, await this.foundIn(parse, what), entry);
    } catch (error) {
      throw error instanceof Stop ? error : readerFailure(view.language, path, error);
    }
  }

  private foundIn({ path, view, uses, declarations }: Parse, what: string): Promise<FoundInFile> {
    const { runes, host, own } = this.by;
    const asked = { uses, declarations };
    if (own !== null && isLarge(view.content)) return own.found({ what, file: path, view }, asked);
    const { parsePath, content, language } = view;
    const find = (tree: ParsedFile['tree']) => foundIn(runes, { path, content, tree, language, newParser: host.newParser }, asked);
    return host.withParsedFile(parsePath, content, find, languageBesideEnding(view));
  }

  private takeKnown({ path, view: { language } }: Parse, known: Declared): void {
    this.declared.push({ path, language, ...known });
  }

  private async load(language: string): Promise<void> {
    if (this.loaded.has(language)) return;
    const failed = await loadGrammar(this.by.host, language);
    if (failed !== null) throw new ReadStopped(failed);
    this.loaded.add(language);
  }

  private take({ path, view: { language }, declarations }: Parse, found: FoundInFile, entry: Entry | null): void {
    const { keys, globals, detected, csharp } = found;
    if (detected !== null) this.detected.set(path, detected);
    if (csharp !== null) this.csharp.set(path, csharp);
    if (declarations) this.declared.push({ path, language, keys, csharp: globals });
    if (entry !== null) this.by.cache!.put(entry, { keys, csharp: globals });
  }
}
