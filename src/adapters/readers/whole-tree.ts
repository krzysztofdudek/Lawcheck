import { readNodes } from '../../protocol/flat-tree.js';
import type { TreeAnswer } from '../../protocol/flat-tree.js';
import type { RuleReadsInput } from './rule-asks.js';
import { ruleReads } from './rule-reads.js';
import type { WholeTree } from '../../core/doors/readers.js';

export async function wholeTree(input: RuleReadsInput, file: { path: string; text: string }): Promise<WholeTree> {
  const { language, absent, tree } = (await ruleReads(input)([])('tree', file)) as TreeAnswer;
  input.record.step(`printing the tree of ${file.path}`, file.path);
  return { language, absent, nodes: tree === null ? null : readNodes(tree, (node) => node) };
}
