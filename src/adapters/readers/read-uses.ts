import { listedFileView } from '@chrisdudek/runes/relations';
import type { ErrorItem } from '../../core/report/shapes.js';
import { decode } from '../../core/text/lines.js';
import { comparePaths } from '../../core/text/order.js';
import type { Use } from '../../core/uses/use.js';
import type { StepRecord } from '../machine/step-record.js';
import { GRAMMARS } from '../own-files/package.js';
import type { ScriptView } from './choose-reader.js';
import { DeclaredCache } from './declared-cache.js';
import { Extraction } from './extraction.js';
import type { Skipped } from './extraction.js';
import { parsesOf } from './parse-plan.js';
import type { Parse } from './parse-plan.js';
import { Resolution } from './resolution.js';
import type { UnreadableConfig } from './resolution.js';
import { RUNES } from './runes.js';
import type { Runes } from './runes.js';
import { readerFailure, ReadStopped, Unreadable } from './unreadable.js';

export interface ReadInput {
  root: string;
  files: string[];
  bytes: (path: string) => Uint8Array;
  ownerOf: (path: string) => string | undefined;
  read: { path: string; view: ScriptView | null }[];
  record: StepRecord;
  grammarDir?: string;
  cacheWrites?: boolean;
  // Who asked for the read, such as the script rule no-todo, when a rule did; the steps name it, so memory-too-large names a step that fits the read.
  asker?: string;
  // A rule's read is shared by every rule of the run, so a file whose use reaches a file that cannot be read fails alone, and the other files keep the uses they get read alone.
  ownFailures?: boolean;
}

interface UsesRead {
  uses: Map<string, Use[]>;
  skipped: Skipped[];
  unreadable: UnreadableConfig[];
}

export type ReadOutcome = UsesRead | { error: ErrorItem };

export async function readUses(input: ReadInput, runes: Runes = RUNES): Promise<ReadOutcome> {
  try {
    return await readAll(input, runes);
  } catch (error) {
    if (error instanceof ReadStopped || error instanceof Unreadable) return { error: error.item };
    throw error;
  }
}

async function readAll(input: ReadInput, runes: Runes): Promise<UsesRead> {
  const uses = new Map<string, Use[]>(input.read.map(({ path }) => [path, []]));
  const parses = parsesOf(input);
  if (parses.size === 0) return { uses, skipped: [], unreadable: [] };
  const { root, files, record, ownerOf } = input;
  const host = runes.createHost(input.grammarDir ?? GRAMMARS);
  const declaring = [...parses.values()].some(({ declarations }) => declarations);
  const cache = declaring ? DeclaredCache.open({ root, files, host, runes, writes: input.cacheWrites !== false }) : null;
  const extraction = new Extraction({ runes, host, cache, record, asked: input.asker === undefined ? '' : ` for ${input.asker}` });
  await extraction.read(parses.values());
  for (const file of extraction.skipped) if (file.uses) uses.delete(file.path);
  const view = listedFileView(files, (path) => decode(input.bytes(path)));
  const resolution = new Resolution({ root, ownerOf, view, runes }, extraction);
  resolveAll(uses, parses, resolution, input.ownFailures === true);
  return { uses, skipped: extraction.skipped, unreadable: resolution.unreadable };
}

function resolveAll(uses: Map<string, Use[]>, parses: Map<string, Parse>, resolution: Resolution, ownFailures: boolean): void {
  for (const path of [...uses.keys()].sort(comparePaths)) {
    const parse = parses.get(path);
    if (parse === undefined) continue;
    try {
      uses.set(path, resolution.usesOf(parse));
    } catch (error) {
      if (!ownFailures || !(error instanceof Unreadable)) throw readerFailure(parse.view.language, path, error);
      uses.delete(path);
      resolution.forget();
    }
  }
}
