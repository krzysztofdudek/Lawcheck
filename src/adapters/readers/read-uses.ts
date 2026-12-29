import { listedFileView } from '@chrisdudek/runes/relations';
import { decode } from '../../core/text/lines.js';
import { comparePaths } from '../../core/text/order.js';
import type { ReadInPart } from '../../core/uses/not-read.js';
import type { Use } from '../../core/uses/use.js';
import type { StepRecord } from '../machine/step-record.js';
import { GRAMMARS } from '../own-files/package.js';
import { DeclaredCache } from './declared-cache.js';
import { Extraction } from './extraction.js';
import { planOf } from './parse-plan.js';
import type { Plan } from './parse-plan.js';
import { usesIn } from './founds.js';
import type { Founds } from './founds.js';
import type { ReaderThreads } from './threads.js';
import { Resolution } from './resolution.js';
import type { RunNames } from './run-names.js';
import type { Host, Runes } from './runes.js';
import { readerFailure, ReadStopped, Unreadable } from './unreadable.js';
import type { Owners, ReadOutcome, Siblings, ToReadForUses, UsesFound } from '../../core/doors/readers.js';

export interface UsesOfRunInput extends Pick<Owners, 'bytes' | 'ownerOf' | 'languageOf'> {
  root: string;
  files: string[];
  record: StepRecord;
  siblings: Siblings;
  grammarDir?: string;
  cacheWrites?: boolean;
  threads: ReaderThreads | null;
  names: RunNames;
  founds: Founds;
}

export interface HowToRead {
  // Who asked for the read, such as the script rule no-todo, when a rule did; the steps name it, so memory-too-large names a step that fits the read.
  asker?: string;
  // A rule's read is shared by every rule of the run, so a file whose use reaches a file that cannot be read fails alone, and the other files keep the uses they get read alone.
  ownFailures?: boolean;
}

interface Resolved {
  content: string;
  uses: Use[];
  inPart: ReadInPart | null;
}

// The reads of uses of one run. The declared names are kept for the run. The uses of a file are resolved once in its portion, for the rules and for may_use alike.
export class UsesOfRun {
  private readonly resolution: Resolution;
  private readonly resolved = new Map<string, Resolved>();
  private readonly host: Host;

  constructor(
    private readonly input: UsesOfRunInput,
    private readonly runes: Runes,
  ) {
    const { root, files, bytes, ownerOf, names } = input;
    this.host = runes.createHost(input.grammarDir ?? GRAMMARS);
    this.resolution = new Resolution({ root, files, ownerOf, view: listedFileView(files, (path) => decode(bytes(path))), runes }, names);
  }

  async read(read: ToReadForUses[], how: HowToRead = {}): Promise<ReadOutcome> {
    try {
      return await this.readAll(read, how);
    } catch (error) {
      if (error instanceof ReadStopped || error instanceof Unreadable) return { error: error.item };
      throw error;
    }
  }

  letGo(): void {
    this.resolution.letGo();
    this.resolved.clear();
  }

  private async readAll(read: ToReadForUses[], { asker, ownFailures = false }: HowToRead): Promise<UsesFound> {
    const { files, bytes, siblings, languageOf, names } = this.input;
    const uses = new Map<string, Use[]>(read.map((file) => [file.path, this.resolvedOf(file) ?? []]));
    const left = read.filter((file) => file.view !== null && this.resolvedOf(file) === null);
    if (left.length === 0) return { uses, inPart: this.inPartOf(uses.keys()), unreadable: [] };
    const plan = planOf({ files, bytes, read: left, siblings, languageOf, isKnown: (group) => names.groups.has(group) });
    await this.extract(plan, asker);
    const { resolution } = this;
    const from = resolution.unreadable.length;
    if (left.some(({ view }) => view?.language === 'csharp')) resolution.prepareCsharp();
    await this.resolveAll(uses, plan, ownFailures);
    return { uses, inPart: this.inPartOf(uses.keys()), unreadable: resolution.unreadable.slice(from) };
  }

  private inPartOf(paths: Iterable<string>): UsesFound['inPart'] {
    const found: UsesFound['inPart'] = new Map();
    for (const path of paths) {
      const why = this.resolved.get(path)?.inPart ?? null;
      if (why !== null) found.set(path, why);
    }
    return found;
  }

  private resolvedOf({ path, view }: ToReadForUses): Use[] | null {
    const known = this.resolved.get(path);
    return known !== undefined && known.content === view?.content ? known.uses : null;
  }

  private async extract({ parses, toLearn }: Plan, asker: string | undefined): Promise<void> {
    const { host, runes, input: { root, files, record, cacheWrites, threads, founds, names } } = this;
    const cache = toLearn.size > 0 ? DeclaredCache.open({ root, files, host, runes, writes: cacheWrites !== false }) : null;
    const extraction = new Extraction({ runes, host, cache, record, threads, founds, asked: asker === undefined ? '' : ` for ${asker}` });
    await extraction.read([...parses.values()]);
    names.take(toLearn, extraction.declared);
  }

  // One file after another, so the many readings a language has for each use are held for one file at a time.
  private async resolveAll(uses: Map<string, Use[]>, { parses }: Plan, ownFailures: boolean): Promise<void> {
    const { founds } = this.input;
    for (const path of [...uses.keys()].sort(comparePaths)) {
      const parse = parses.get(path);
      if (parse === undefined) continue;
      const { content, language } = parse.view;
      const found = await founds.get(path, content, { uses: true, declarations: false });
      if (found?.uses === undefined) throw new Error(`nothing was found in ${path}`);
      try {
        const own = this.resolution.usesOf(parse, usesIn(found.uses));
        uses.set(path, own);
        this.resolved.set(path, { content, uses: own, inPart: this.resolution.inPartOf(parse, own) });
        founds.taken(path);
      } catch (error) {
        if (error instanceof ReadStopped) throw error;
        if (!ownFailures || !(error instanceof Unreadable) || error.endsRun) throw readerFailure(language, path, error);
        uses.delete(path);
        this.resolution.forget();
      }
    }
  }
}
