import { siblingsOf } from './choose-reader.js';
import type { OpenReader, Reads } from '../../core/doors/readers.js';
import { GRAMMARS } from '../own-files/package.js';
import { OwnThread } from './own-thread.js';
import type { RuleReadsInput } from './rule-asks.js';
import { RUNES } from './runes.js';
import type { Runes } from './runes.js';
import { UsesOfRun } from './read-uses.js';
import { TreeReads } from './tree-reads.js';
import { Turns } from './turns.js';
import { UsesReads } from './uses-reads.js';

export interface OpenInput extends RuleReadsInput {
  cacheWrites?: boolean;
}

export function openReader(input: OpenInput, runes: Runes = RUNES): OpenReader {
  // Only the readers of this package cross to a thread.
  const { grammarDir = GRAMMARS, record } = input;
  const own = runes === RUNES ? new OwnThread({ grammarDir, record, makeRoom: () => trees.makeRoom() }) : null;
  const reading = { input, runes, siblings: siblingsOf(input.files), turns: new Turns(), own };
  const trees = new TreeReads(reading);
  const usesOfRun = new UsesOfRun({ ...input, siblings: reading.siblings, own }, runes);
  let uses = new UsesReads(reading, usesOfRun);
  return {
    serve: (bound, asker) => {
      const treeOf = trees.forRule(bound, asker);
      const usesOf = uses.forRule(bound, asker);
      return (what, file) => (what === 'tree' ? treeOf(file) : usesOf(file));
    },
    uses: (files) => usesOfRun.read(files),
    ownerOf: input.ownerOf,
    letGo: () => {
      trees.letGo();
      usesOfRun.letGo();
      uses = new UsesReads(reading, usesOfRun);
    },
  };
}

// The reads of a reader that is opened for them alone.
export function ruleReads(input: RuleReadsInput, runes: Runes = RUNES): Reads {
  return openReader(input, runes).serve;
}
