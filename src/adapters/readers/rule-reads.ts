import { siblingsOf } from './choose-reader.js';
import type { Reads } from '../../core/doors/readers.js';
import type { RuleReadsInput } from './rule-asks.js';
import { RUNES } from './runes.js';
import type { Runes } from './runes.js';
import { TreeReads } from './tree-reads.js';
import { Turns } from './turns.js';
import { UsesReads } from './uses-reads.js';

export function ruleReads(input: RuleReadsInput, runes: Runes = RUNES): Reads {
  const reading = { input, runes, siblings: siblingsOf(input.files), turns: new Turns() };
  const trees = new TreeReads(reading);
  const uses = new UsesReads(reading);
  return (bound, asker) => {
    const treeOf = trees.forRule(bound, asker);
    const usesOf = uses.forRule(bound, asker);
    return (what, file) => (what === 'tree' ? treeOf(file) : usesOf(file));
  };
}
