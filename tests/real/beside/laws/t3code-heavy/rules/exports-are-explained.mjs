import { rootOf } from './lib/tree.mjs';

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  return root.children.flatMap((node, at) => (node.type === 'export_statement' && root.children[at - 1]?.type !== 'comment' ? [{ line: node.line, message: 'exports something with no comment that says what it is for' }] : []));
}
