export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const findings = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const body = node.type === 'catch_clause' ? node.children.find((child) => child.field === 'body') : undefined;
    if (body?.children.every((child) => !child.named)) findings.push({ line: node.line, message: 'drops an error without a word' });
    stack.push(...node.children);
  }
  return findings;
}
