import { siblingsOf } from './choose-reader.js';
import type { OpenReader, Reads } from '../../core/doors/readers.js';
import { PARSE_THREAD_BYTES } from '../../core/report/limits.js';
import { cores, spare } from '../machine/capacity.js';
import { GRAMMARS } from '../own-files/package.js';
import { collectGarbage } from './collect-garbage.js';
import { Founds } from './founds.js';
import { RunNames } from './run-names.js';
import { CODE_FROM, ReaderThreads } from './threads.js';
import type { RuleReadsInput } from './rule-asks.js';
import { POOL_HEAP_BYTES } from './parse-pool.js';
import { RUNES } from './runes.js';
import type { Runes } from './runes.js';
import { UsesOfRun } from './read-uses.js';
import { TreeReads } from './tree-reads.js';
import { Turns } from './turns.js';
import { UsesReads } from './uses-reads.js';

export interface OpenInput extends RuleReadsInput {
  cacheWrites?: boolean;
}

// How many threads the machine has room for. Only the readers of this package cross to a thread.
function roomFor({ threads }: OpenInput): number {
  return threads ?? Math.min(cores(), Math.floor(spare() / 4 / PARSE_THREAD_BYTES));
}

export function openReader(input: OpenInput, runes: Runes = RUNES): OpenReader {
  const { grammarDir = GRAMMARS, record } = input;
  // The thread that watches reads the memory of the whole process, and the kept trees and the threads are all the reader can give back of it.
  const release = async () => {
    trees.giveUp();
    await threads?.end();
    collectGarbage();
  };
  const hold = () => void record.holding(release);
  const { threadBytes: heap = POOL_HEAP_BYTES, threadsFrom: from = CODE_FROM } = input;
  const threads = runes === RUNES ? new ReaderThreads({ grammarDir, record, room: roomFor(input), heap, from, onStart: hold }) : null;
  const names = new RunNames();
  const founds = new Founds((group) => names.groups.has(group));
  const reading = { input, runes, siblings: siblingsOf(input.files), turns: new Turns(), threads, founds };
  const trees = new TreeReads(reading, hold);
  const usesOfRun = new UsesOfRun({ ...input, siblings: reading.siblings, threads, founds, names }, runes);
  let uses = new UsesReads(reading, usesOfRun);
  return {
    expectUses: (paths) => founds.expect(paths),
    serve: (bound, asker) => {
      const treeOf = trees.forRule(bound, asker);
      const usesOf = uses.forRule(bound, asker);
      return (what, file) => (what === 'tree' ? treeOf(file) : usesOf(file));
    },
    uses: (files) => reading.turns.take(() => usesOfRun.read(files)),
    ownerOf: input.ownerOf,
    letGo: () => {
      trees.letGo();
      founds.letGo();
      usesOfRun.letGo();
      uses = new UsesReads(reading, usesOfRun);
    },
  };
}

// The reads of a reader that is opened for them alone.
export function ruleReads(input: RuleReadsInput, runes: Runes = RUNES): Reads {
  return openReader(input, runes).serve;
}
