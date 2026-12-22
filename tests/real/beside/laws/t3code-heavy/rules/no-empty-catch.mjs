import { below, field, rootOf } from './lib/tree.mjs';

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const findings = [];
  for (const node of below(root)) {
    if (node.type === 'catch_clause' && field(node, 'body')?.children.every((child) => !child.named)) findings.push({ line: node.line, message: 'drops an error without a word' });
  }
  return findings;
}
