import { HEAVY_BYTES, isLarge } from '../../core/report/limits.js';
import { comparePaths } from '../../core/text/order.js';
import { partsIn } from '../../parser/found-in.js';
import type { ScriptView } from '../../core/doors/readers.js';
import type { Wanted } from '../../protocol/parse-thread.js';
import type { StepRecord } from '../machine/step-record.js';
import { jobOf } from './choose-reader.js';
import type { DeclaredCache, Entry } from './declared-cache.js';
import { foundOf } from './founds.js';
import type { Found, Founds, Given } from './founds.js';
import { loadGrammar } from './grammars.js';
import type { Parse } from './parse-plan.js';
import { ALONE, POOL_CHARS } from './parse-pool.js';
import type { ParsePool } from './parse-pool.js';
import type { Host, Runes } from './runes.js';
import { AHEAD } from './threads.js';
import type { ReaderThreads } from './threads.js';
import { readerFailure, ReadStopped, requireParser } from './unreadable.js';
import type { DeclaredIn } from './run-names.js';

interface With {
  runes: Runes;
  host: Host;
  cache: DeclaredCache | null;
  record: StepRecord;
  // Null when the readers cannot cross to a thread.
  threads: ReaderThreads | null;
  founds: Founds;
  // The end of a step's name, which says who asked for the read.
  asked: string;
}

// A file of the plan with its text, which the disk gives anew at each look at its view.
interface Opened {
  view: ScriptView;
  wanted: Wanted;
  entry: Entry | null;
}

interface Going {
  file: Opened;
  answer: Promise<Found | null>;
}

// The longest file whose uses are read, where it is long enough to take much of the memory by itself.
function longestOf(parses: Parse[]): string {
  let longest = '';
  let chars = HEAVY_BYTES;
  // The view of a file read only for its names reads the disk, so it is not looked at.
  for (const parse of parses) {
    if (!parse.uses) continue;
    const { length } = parse.view.content;
    if (length <= chars) continue;
    longest = parse.path;
    chars = length;
  }
  return longest;
}

// Reads what files declare and use. The answers are taken in the order of the paths, so the first failure is the same however many threads read them.
export class Extraction {
  readonly declared: DeclaredIn[] = [];
  private readonly loaded = new Set<string>();
  private readonly going: Going[] = [];
  // Files that wait until they hold enough code to start threads for.
  private readonly few: Opened[] = [];
  private size = 0;

  constructor(private readonly by: With) {}

  async read(parses: Parse[]): Promise<void> {
    const { cache, record, asked } = this.by;
    try {
      for (const parse of [...parses].sort((a, b) => comparePaths(a.path, b.path))) await this.open(parse);
      await this.readFew();
      while (this.going.length > 0) await this.finishFirst();
    } catch (error) {
      cache?.write(false);
      throw error;
    }
    this.declared.sort((a, b) => comparePaths(a.path, b.path));
    // From here no file is parsed, so the memory the run gains belongs to no file but one that is long by itself, and a file found in the cache must not change which file the last parse leaves named.
    record.step(`resolving the uses${asked}`, longestOf(parses));
    cache?.write(true);
  }

  private async open(planned: Parse): Promise<void> {
    const { cache, record, founds, threads } = this.by;
    const { path, uses, declarations } = planned;
    record.step(this.stepOf(path, uses));
    // Each look at the view of a planned file can read the disk again, so what follows takes this copy.
    const { view } = planned;
    const { language, content } = view;
    const entry = cache?.entryOf({ path, view, uses, declarations }) ?? null;
    const known = entry === null || uses ? undefined : cache!.get(entry);
    if (known !== undefined) return void this.declared.push({ path, language, ...known });
    const file = { view, wanted: { file: path, language, uses, declarations }, entry };
    const held = founds.get(path, content, file.wanted);
    const pool = threads?.pool ?? null;
    const isPooled = held === null && threads !== null && pool !== null && content.length <= POOL_CHARS;
    if (!isPooled) await this.readFew();
    if (held !== null) return this.wait({ file, answer: held });
    if (!isPooled) return this.here(file);
    this.few.push(file);
    this.size += content.length;
    if (pool.hasThreads || this.size >= threads.from) for (const one of this.few.splice(0)) await this.send(one, pool);
  }

  // The files that wait come before the next one in the order of the paths, so a failure among them is met first.
  private async readFew(): Promise<void> {
    for (const file of this.few.splice(0)) await this.here(file);
  }

  private stepOf(path: string, uses: boolean): string {
    return `${uses ? `reading the uses of ${path}` : `reading what ${path} declares`}${this.by.asked}`;
  }

  private send(file: Opened, pool: ParsePool): Promise<void> {
    return this.wait({ file, answer: this.hold(file, pool.parse(jobOf(file.view, { tree: false, wanted: file.wanted }))) });
  }

  // Only the uses are asked for again, by the next rule or by may_use, so no more than the text of the portion is held.
  private hold({ view, wanted }: Opened, given: Promise<Given | typeof ALONE>): Promise<Found | null> {
    if (wanted.uses) return this.by.founds.hold(wanted, view.content, given);
    return given.then((one) => (one === ALONE ? null : foundOf(one)));
  }

  private async wait(going: Going): Promise<void> {
    this.going.push(going);
    if (this.going.length >= AHEAD) await this.finishFirst();
  }

  private async finishFirst(): Promise<void> {
    const { file, answer } = this.going.shift()!;
    await this.take(file, (await answer) ?? (await this.alone(file, true)));
  }

  private async here(file: Opened): Promise<void> {
    while (this.going.length > 0) await this.finishFirst();
    await this.take(file, await this.alone(file, false));
  }

  // In the command, or in a thread of its own where a large file, or one the pool gave up, would leave its memory behind.
  private async alone(file: Opened, isGivenUp: boolean): Promise<Found> {
    const { record, runes, host, threads } = this.by;
    const { view, wanted } = file;
    await this.load(view.language);
    const what = this.stepOf(wanted.file, wanted.uses);
    const isOwn = threads !== null && (isLarge(view.content) || (isGivenUp && threads.pool !== null));
    // The step names its file only from here, so the memory it may add counts from the parse and not from the grammar loaded before it.
    record.step(what, wanted.file);
    const asked = { tree: false, wanted };
    const parsed = isOwn ? threads.own.read({ what, file: wanted.file, view, ...asked }) : partsIn(host, runes, jobOf(view, asked));
    void this.hold(file, parsed);
    return foundOf(requireParser(await parsed, what, wanted.file));
  }

  private async load(language: string): Promise<void> {
    if (this.loaded.has(language)) return;
    const failed = await loadGrammar(this.by.host, language);
    if (failed !== null) throw new ReadStopped(failed);
    this.loaded.add(language);
  }

  private async take({ wanted, entry }: Opened, { names, uses: given, failed }: Found): Promise<void> {
    const { file: path, language, uses, declarations } = wanted;
    if ((uses && given === undefined) || (declarations && names === undefined)) {
      // A thread says only that the parser failed, and a grammar that cannot be loaded has a message of its own.
      await this.load(language);
      throw readerFailure(language, path, new Error(failed ?? 'the parser gave nothing'));
    }
    if (names === undefined || !declarations) return;
    this.declared.push({ path, language, ...names });
    if (entry !== null) this.by.cache!.put(entry, names);
  }
}
