import { nodes, textOf } from './lib/nodes.mjs';

const CLOCK = { new_expression: ['constructor', 'Date'], call_expression: ['function', 'Date.now'] };

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  return nodes(root)
    .filter((node) => {
      const [field, name] = CLOCK[node.type] ?? [];
      const callee = node.children.find((child) => child.field === field);
      return callee !== undefined && field !== undefined && textOf(file, callee) === name;
    })
    .map((node) => ({ line: node.line, message: 'reads the clock' }));
}
