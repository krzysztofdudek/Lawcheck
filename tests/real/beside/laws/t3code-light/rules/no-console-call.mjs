import { below, field, rootOf, textOf } from './lib/tree.mjs';

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const findings = [];
  for (const node of below(root)) {
    const callee = node.type === 'call_expression' ? field(node, 'function') : undefined;
    if (callee !== undefined && textOf(callee, file.text).startsWith('console.')) findings.push({ line: node.line, message: `calls ${textOf(callee, file.text)}` });
  }
  return findings;
}
