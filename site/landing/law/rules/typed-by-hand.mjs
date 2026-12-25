import { nodes, textOf } from './lib/nodes.mjs';

const VALUE = /#[0-9a-f]{3,8}\b|\b\d+(\.\d+)?\b/gi;

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  return nodes(root)
    .filter((node) => node.type === 'string_fragment')
    .flatMap((node) => {
      const text = textOf(file, node);
      return [...text.matchAll(VALUE)].map((match) => {
        const line = node.line + text.slice(0, match.index).split('\n').length - 1;
        return { line, message: `types ${match[0]} by hand` };
      });
    });
}
