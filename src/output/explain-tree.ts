import type { Hide } from '../core/review/masking.js';
import { plural } from '../core/text/numbers.js';
import { documentOf, shownWith } from './safe.js';
import type { Shown } from './safe.js';
import { present } from '../core/text/present.js';

const TREE_DEPTH = 12;
const TREE_LINES = 200;
const LEAF_CHARS = 40;
const IN_A_RULE = "In a rule: node.text is the text of a node, node.child('<field>') its child in that field, node.parent the node above it.";

const NO_TREE = {
  'no-reader': () => 'no reader reads the language of this file, or a Vue or Svelte file has no script block',
  'reader-failed': (language: string | null) => `Lawcheck could not load the grammar of ${language}, or the parser failed on the file`,
};

export interface NodeOfTree {
  type: string;
  named: boolean;
  field: string | null;
  start: number;
  end: number;
  line: number;
  parent: number | null;
}

export interface TreeOfFile {
  path: string;
  text: string;
  language: string | null;
  absent: keyof typeof NO_TREE | null;
  // The nodes in preorder, each after its parent, or null when the file has no tree.
  nodes: NodeOfTree[] | null;
}

export function treeJson({ path, language, absent, nodes }: TreeOfFile): string {
  return documentOf({ schema: 'lawcheck-explain/0', subject: 'tree', path, language, absent, nodes });
}

export function treeText({ path, text, language, absent, nodes }: TreeOfFile, hide: Hide): string {
  const shown = shownWith(hide);
  const named = language === null ? '' : `${language}  `;
  if (absent !== null) return `${shown(path)}  ${named}no tree: ${absent}, ${NO_TREE[absent](language)}\n`;
  const all = present(nodes);
  const count = all.filter((node) => node.named).length;
  return [`${shown(path)}  ${named}${plural(all.length, 'node')}, ${count} named`, ...nodeLines(all, text, count, shown), IN_A_RULE].join('\n') + '\n';
}

interface Shape {
  depth: Int32Array;
  // The named nodes right under each node, and all of them below it.
  children: Int32Array;
  below: Int32Array;
}

// A tree can be thousands of nodes deep, so nothing here recurses: the nodes come in preorder, each after its parent.
function measured(nodes: NodeOfTree[]): Shape {
  const up = new Int32Array(nodes.length).fill(-1);
  const depth = new Int32Array(nodes.length);
  const children = new Int32Array(nodes.length);
  const below = new Int32Array(nodes.length);
  nodes.forEach(({ parent, named }, at) => {
    if (parent === null) return;
    const over = present(nodes[parent]).named ? parent : present(up[parent]);
    up[at] = over;
    if (over < 0) return;
    depth[at] = present(depth[over]) + 1;
    if (named) children[over] = present(children[over]) + 1;
  });
  for (let at = nodes.length - 1; at >= 0; at--) {
    const over = present(up[at]);
    if (present(nodes[at]).named && over >= 0) below[over] = present(below[over]) + present(below[at]) + 1;
  }
  return { depth, children, below };
}

function leafText(text: string, shown: Shown): string {
  // A pair of code units makes at most one character, so this start is enough of a leaf as large as its file.
  const points = Array.from(text.slice(0, 2 * LEAF_CHARS + 2));
  return `"${shown(points.length > LEAF_CHARS ? `${points.slice(0, LEAF_CHARS).join('')}...` : text)}"`;
}

function nodeLines(nodes: NodeOfTree[], text: string, count: number, shown: Shown): string[] {
  const { depth, children, below } = measured(nodes);
  const endOf = ({ start, end }: NodeOfTree, at: number): string => {
    if (depth[at] === TREE_DEPTH - 1 && present(below[at]) > 0) return `  ... ${plural(present(below[at]), 'named node')} below`;
    return children[at] === 0 ? `  ${leafText(text.slice(start, end), shown)}` : '';
  };
  const lines: string[] = [];
  let seen = 0;
  for (const [at, node] of nodes.entries()) {
    if (!node.named) continue;
    seen++;
    if (present(depth[at]) >= TREE_DEPTH) continue;
    if (lines.length === TREE_LINES) return [...lines, `  ... ${count - seen + 1} more named nodes; --json gives every node`];
    const field = node.field === null ? '' : `${node.field}: `;
    lines.push(`${'  '.repeat(present(depth[at]) + 1)}${field}${node.type}  line ${node.line}${endOf(node, at)}`);
  }
  return lines;
}
