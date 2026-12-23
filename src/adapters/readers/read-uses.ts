import { listedFileView } from '@chrisdudek/runes/relations';
import { decode } from '../../core/text/lines.js';
import { comparePaths } from '../../core/text/order.js';
import type { Use } from '../../core/uses/use.js';
import type { StepRecord } from '../machine/step-record.js';
import { GRAMMARS } from '../own-files/package.js';
import { DeclaredCache } from './declared-cache.js';
import { Extraction } from './extraction.js';
import { planOf } from './parse-plan.js';
import type { Plan } from './parse-plan.js';
import { Resolution } from './resolution.js';
import { RunNames } from './run-names.js';
import type { Host, Runes } from './runes.js';
import { readerFailure, ReadStopped, Unreadable } from './unreadable.js';
import type { Owners, ReadOutcome, Siblings, ToReadForUses, UsesFound } from '../../core/doors/readers.js';

export interface UsesOfRunInput extends Pick<Owners, 'bytes' | 'ownerOf'> {
  root: string;
  files: string[];
  record: StepRecord;
  siblings: Siblings;
  grammarDir?: string;
  cacheWrites?: boolean;
}

export interface HowToRead {
  // Who asked for the read, such as the script rule no-todo, when a rule did; the steps name it, so memory-too-large names a step that fits the read.
  asker?: string;
  // A rule's read is shared by every rule of the run, so a file whose use reaches a file that cannot be read fails alone, and the other files keep the uses they get read alone.
  ownFailures?: boolean;
}

// The reads of uses of one run. The declared names and the resolver are kept from one read to the next, and the files read are not.
export class UsesOfRun {
  private readonly names = new RunNames();
  private readonly resolution: Resolution;
  private readonly host: Host;

  constructor(
    private readonly input: UsesOfRunInput,
    private readonly runes: Runes,
  ) {
    const { root, files, bytes, ownerOf } = input;
    this.host = runes.createHost(input.grammarDir ?? GRAMMARS);
    this.resolution = new Resolution({ root, ownerOf, view: listedFileView(files, (path) => decode(bytes(path))), runes }, this.names);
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
  }

  private async readAll(read: ToReadForUses[], { asker, ownFailures = false }: HowToRead): Promise<UsesFound> {
    const uses = new Map<string, Use[]>(read.map(({ path }) => [path, []]));
    const { files, bytes, siblings } = this.input;
    const plan = planOf({ files, bytes, read, siblings, isKnown: (group) => this.names.groups.has(group) });
    if (plan.parses.size === 0) return { uses, skipped: [], unreadable: [] };
    const extraction = await this.extracted(plan, asker);
    const skipped = extraction.skipped.filter((file) => file.uses);
    for (const group of plan.groups) skipped.push(...(this.names.groups.get(group) ?? []).filter(({ path }) => !uses.has(path)));
    for (const file of skipped) uses.delete(file.path);
    const { resolution } = this;
    const from = resolution.unreadable.length;
    if (extraction.csharp.size > 0) resolution.resolveCsharp(extraction);
    this.resolveAll(uses, plan, extraction, ownFailures);
    return { uses, skipped, unreadable: resolution.unreadable.slice(from) };
  }

  private async extracted({ parses, toLearn }: Plan, asker: string | undefined): Promise<Extraction> {
    const { host, runes, input: { root, files, record, cacheWrites } } = this;
    const cache = toLearn.size > 0 ? DeclaredCache.open({ root, files, host, runes, writes: cacheWrites !== false }) : null;
    const extraction = new Extraction({ runes, host, cache, record, asked: asker === undefined ? '' : ` for ${asker}` });
    await extraction.read(parses.values());
    this.names.take(toLearn, extraction);
    return extraction;
  }

  private resolveAll(uses: Map<string, Use[]>, { parses }: Plan, extraction: Extraction, ownFailures: boolean): void {
    for (const path of [...uses.keys()].sort(comparePaths)) {
      const parse = parses.get(path);
      if (parse === undefined) continue;
      try {
        uses.set(path, this.resolution.usesOf(parse, extraction));
      } catch (error) {
        if (!ownFailures || !(error instanceof Unreadable) || error.endsRun) throw readerFailure(parse.view.language, path, error);
        uses.delete(path);
        this.resolution.forget();
      }
    }
  }
}
