export function* below(root) {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    yield node;
    for (let at = node.children.length - 1; at >= 0; at--) stack.push(node.children[at]);
  }
}

export async function rootOf(file) {
  const { root } = await file.tree();
  return root;
}

export const field = (node, name) => node.children.find((child) => child.field === name);

export const textOf = (node, text) => text.slice(node.start, node.end);
