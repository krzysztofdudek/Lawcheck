import { below, rootOf } from './lib/tree.mjs';

const MOST = 120;
const FUNCTION = /^(?:function_declaration|function_expression|arrow_function|method_definition|generator_function|generator_function_declaration)$/;

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const findings = [];
  for (const node of below(root)) {
    if (!FUNCTION.test(node.type)) continue;
    const lines = file.text.slice(node.start, node.end).split('\n').length;
    if (lines > MOST) findings.push({ line: node.line, message: `holds a function of ${lines} lines, and the most is ${MOST}` });
  }
  return findings;
}
