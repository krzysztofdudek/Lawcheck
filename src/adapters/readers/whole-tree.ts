import { readNodes } from '../../protocol/flat-tree.js';
import type { Absent, FlatNode, TreeAnswer } from '../../protocol/flat-tree.js';
import type { RuleReadsInput } from './rule-asks.js';
import { ruleReads } from './rule-reads.js';

export interface WholeTree {
  language: string | null;
  absent: Absent | null;
  nodes: FlatNode[] | null;
}

export async function wholeTree(input: RuleReadsInput, file: { path: string; text: string }): Promise<WholeTree> {
  const { language, absent, tree } = (await ruleReads(input)([])('tree', file)) as TreeAnswer;
  // A step that names no file: the JSON of a tree near 512 KiB grows the run by more than the memory one file's read may add, so under the read's step it ended with memory-too-large; the bound of the whole run still holds.
  input.record.step(`printing the tree of ${file.path}`);
  return { language, absent, nodes: tree === null ? null : readNodes(tree, (node) => node) };
}
