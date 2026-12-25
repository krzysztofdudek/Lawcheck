export function nodes(root) {
  const found = [];
  const stack = root === null ? [] : [root];
  while (stack.length > 0) {
    const node = stack.pop();
    found.push(node);
    stack.push(...node.children);
  }
  return found;
}

export const textOf = (file, node) => file.text.slice(node.start, node.end);
