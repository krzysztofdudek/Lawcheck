export type Absent = 'no-reader' | 'reader-failed';

// A tree crosses to the rule runner as numbers, NODE_INTS to a node in preorder (parent, type, field, named, start, end, line, column), so neither side recurses on a deep tree.
const NODE_INTS = 8;

export interface FlatTree {
  types: string[];
  fields: string[];
  nodes: Int32Array<ArrayBuffer>;
}

export function nodesOf({ nodes }: FlatTree): number {
  return nodes.length / NODE_INTS;
}

// The text goes with the tree of a rule about the whole project, whose runner holds no text of the file.
type Read = { language: string; tree: FlatTree; absent: null } | { language: string | null; tree: null; absent: Absent };

export type TreeAnswer = Read & { text?: string };

export type UsesAnswer<RuleUse> = { uses: RuleUse[]; absent: null } | { uses: null; absent: Absent };

export interface FlatNode {
  type: string;
  named: boolean;
  field: string | null;
  start: number;
  end: number;
  line: number;
  column: number;
  parent: number | null;
}

function indexIn(names: Map<string, number>, name: string): number {
  let at = names.get(name);
  if (at === undefined) names.set(name, (at = names.size));
  return at;
}

export class FlatTreeWriter {
  private readonly types = new Map<string, number>();
  private readonly fields = new Map<string, number>();
  private nodes = new Int32Array(NODE_INTS * 1024);
  private count = 0;

  add({ parent, type, field, named, start, end, line, column }: FlatNode): number {
    const at = this.count * NODE_INTS;
    if (at === this.nodes.length) this.grow();
    const fieldAt = field === null ? -1 : indexIn(this.fields, field);
    this.nodes.set([parent ?? -1, indexIn(this.types, type), fieldAt, named ? 1 : 0, start, end, line, column], at);
    return this.count++;
  }

  tree(): FlatTree {
    return { types: [...this.types.keys()], fields: [...this.fields.keys()], nodes: this.nodes.slice(0, this.count * NODE_INTS) };
  }

  private grow(): void {
    const grown = new Int32Array(this.nodes.length * 2);
    grown.set(this.nodes);
    this.nodes = grown;
  }
}

export function readNodes<Node>({ types, fields, nodes }: FlatTree, make: (node: FlatNode, made: Node[]) => Node): Node[] {
  const made: Node[] = [];
  for (let at = 0; at < nodes.length; at += NODE_INTS) {
    const parent = nodes[at]!;
    const field = nodes[at + 2]!;
    const node: FlatNode = {
      type: types[nodes[at + 1]!]!,
      named: nodes[at + 3] === 1,
      field: field < 0 ? null : fields[field]!,
      start: nodes[at + 4]!,
      end: nodes[at + 5]!,
      line: nodes[at + 6]!,
      column: nodes[at + 7]!,
      parent: parent < 0 ? null : parent,
    };
    made.push(make(node, made));
  }
  return made;
}
