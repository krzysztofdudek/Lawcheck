import { below, rootOf } from './lib/tree.mjs';

const MOST = 140;
const LEFT_OUT = new Set(['comment', 'string_fragment', 'escape_sequence', 'html_comment']);

function spansOf(node, lines) {
  const spans = [];
  let { line, column } = node;
  let left = node.end - node.start;
  while (left > 0) {
    const width = Math.min(left, lines[line - 1].length - column);
    spans.push({ line, from: column, to: column + width });
    left -= width + 1;
    line++;
    column = 0;
  }
  return spans;
}

// The tree of a Vue file holds only its script blocks, so its markup and styles have no width here.
function widthsOf(root, lines) {
  const ends = new Map();
  const texts = [];
  for (const { node } of below(root, (inner) => !LEFT_OUT.has(inner.type))) {
    if (LEFT_OUT.has(node.type)) texts.push(...spansOf(node, lines));
    else if (node.children.length === 0) for (const { line, to } of spansOf(node, lines)) ends.set(line, Math.max(ends.get(line) ?? 0, to));
  }
  const widths = new Map(ends);
  for (const { line, from, to } of texts) if (from < (ends.get(line) ?? 0)) widths.set(line, widths.get(line) - (to - from));
  return widths;
}

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const lines = file.text.split('\n');
  return [...widthsOf(root, lines)]
    .filter(([, width]) => width > MOST)
    .map(([line, width]) => ({ line, amount: width, message: `has {amount} characters of code, its strings and comments left out, and the most is ${MOST}; break the line, or give a part of it a name` }));
}
