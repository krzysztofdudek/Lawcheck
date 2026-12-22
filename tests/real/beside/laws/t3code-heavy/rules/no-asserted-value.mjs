import { below, rootOf } from './lib/tree.mjs';

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const findings = [];
  for (const node of below(root)) if (node.type === 'non_null_expression') findings.push({ line: node.line, message: 'claims with ! that a value is there' });
  return findings;
}
