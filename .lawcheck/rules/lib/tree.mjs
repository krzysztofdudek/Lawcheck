export async function rootOf(file) {
  const { root, absent } = await file.tree();
  if (root === null && absent !== 'no-reader') throw new Error(`the syntax tree of ${file.path} is absent (${absent}), so this rule cannot judge it`);
  return root;
}

export function fieldOf(node, name) {
  return node.children.find((child) => child.field === name);
}

export function* below(node, into = () => true) {
  for (const child of node.children) {
    yield { node: child, parent: node };
    if (into(child)) yield* below(child, into);
  }
}

export function textOf(node, text) {
  return text.slice(node.start, node.end);
}
