import { readNodes } from '../protocol/flat-tree.js';
import type { Absent, TreeAnswer } from '../protocol/flat-tree.js';
import type { Asked, FromRunner } from '../protocol/runner-messages.js';

interface TreeNode {
  type: string;
  named: boolean;
  field: string | null;
  start: number;
  end: number;
  line: number;
  column: number;
  children: TreeNode[];
}

function treeOf(answer: TreeAnswer): { language: string | null; root: TreeNode | null; absent: Absent | null } {
  if (answer.tree === null) return { language: answer.language, root: null, absent: answer.absent };
  const nodes = readNodes<TreeNode>(answer.tree, ({ type, named, field, start, end, line, column, parent }, made) => {
    const node: TreeNode = { type, named, field, start, end, line, column, children: [] };
    if (parent !== null) made[parent]!.children.push(node);
    return node;
  });
  return { language: answer.language, root: nodes[0]!, absent: null };
}

export interface Call {
  ended: boolean;
  asks: Promise<unknown>[];
}

const answers = new Map<number, (value: unknown) => void>();
let asked = 0;

interface Asking {
  send: (message: FromRunner) => void;
  read: (value: unknown) => unknown;
}

function asking(what: Asked, call: Call, { send, read }: Asking): () => Promise<unknown> {
  let answer: Promise<unknown> | null = null;
  return () => {
    if (call.ended) return Promise.reject(new Error(`${what}() was called after its call of check ended`));
    if (answer === null) {
      const id = asked++;
      answer = new Promise((resolve) => answers.set(id, resolve)).then(read);
      call.asks.push(answer);
      send({ kind: 'ask', id, what });
    }
    return answer;
  };
}

export function readersOf(call: Call, send: Asking['send']): { tree(): Promise<unknown>; uses(): Promise<unknown> } {
  return {
    tree: asking('tree', call, { send, read: (value) => treeOf(value as TreeAnswer) }),
    uses: asking('uses', call, { send, read: (value) => value }),
  };
}

export function settleAsk(id: number, value: unknown): void {
  answers.get(id)?.(value);
  answers.delete(id);
}

export function forgetAsks(): void {
  answers.clear();
}
