// The node of a syntax tree as a rule meets it. The parent and the text stand on the class, so a rule that lists the keys of a node, copies it or writes it as JSON meets what it met before them.

export interface NodeKeys {
  type: string;
  named: boolean;
  field: string | null;
  start: number;
  end: number;
  line: number;
  column: number;
}

// A rule written before these keys may set one of its own on a node, and that one then stands in place of ours.
function own(node: object, key: string, value: unknown): void {
  Object.defineProperty(node, key, { value, writable: true, enumerable: true, configurable: true });
}

export class TreeNode {
  declare type: string;
  declare named: boolean;
  declare field: string | null;
  declare start: number;
  declare end: number;
  declare line: number;
  declare column: number;
  declare children: TreeNode[];
  readonly #source: string;
  readonly #above: TreeNode | null;

  // Every rule of a runner gets nodes of this one class, so a rule that replaced a getter would answer for the next.
  static {
    Object.freeze(this.prototype);
    Object.freeze(this);
  }

  constructor({ type, named, field, start, end, line, column }: NodeKeys, source: string, above: TreeNode | null) {
    this.type = type;
    this.named = named;
    this.field = field;
    this.start = start;
    this.end = end;
    this.line = line;
    this.column = column;
    this.children = [];
    this.#source = source;
    this.#above = above;
  }

  get text(): string {
    return this.#source.slice(this.start, this.end);
  }

  set text(value: unknown) {
    own(this, 'text', value);
  }

  get parent(): TreeNode | null {
    return this.#above;
  }

  set parent(value: unknown) {
    own(this, 'parent', value);
  }

  get child(): (field: string) => TreeNode | null {
    return (field) => this.children.find((child) => child.field === field) ?? null;
  }

  set child(value: unknown) {
    own(this, 'child', value);
  }
}
