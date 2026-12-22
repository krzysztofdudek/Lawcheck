import { below, rootOf } from './lib/tree.mjs';

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const findings = [];
  for (const node of below(root)) {
    if (node.type === 'ternary_expression' && node.children.some((child) => child.type === 'ternary_expression')) findings.push({ line: node.line, message: 'puts one ?: inside another' });
  }
  return findings;
}
