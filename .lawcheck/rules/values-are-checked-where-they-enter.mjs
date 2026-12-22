import { below, fieldOf, rootOf, textOf } from './lib/tree.mjs';

// The modules that read data from outside: what comes in through them is unchecked until they check it.
const EDGE = [
  /^src\/adapters\//,
  /^src\/protocol\//,
  /^src\/core\/law\/(?:nodes|law-nodes)\.ts$/,
  /^src\/core\/settings\/(?:read-config|reviewer|runners)\.ts$/,
];
const FIX = 'check the value in the module that reads it from outside, so that its type says what is known';

const isConst = (node, text) => /(?:\bas\s+const|^<\s*const\s*>[^]*)$/.test(textOf(node, text));

function problemOf(node, text) {
  if (node.type === 'non_null_expression') return 'marks a value as not null with !';
  if ((node.type === 'variable_declarator' || node.type === 'public_field_definition') && node.children.some((child) => child.type === '!')) {
    return 'marks a variable or a field as assigned with !';
  }
  if ((node.type === 'as_expression' || node.type === 'type_assertion') && !isConst(node, text)) return 'casts a value to a type';
  return null;
}

export async function check({ files: [file] }) {
  if (EDGE.some((edge) => edge.test(file.path))) return [];
  const root = await rootOf(file);
  if (root === null) return [];
  const found = [];
  for (const { node } of below(root)) {
    const problem = problemOf(node, file.text);
    if (problem !== null) found.push({ line: node.line, message: `${problem}; ${FIX}` });
  }
  return found;
}
