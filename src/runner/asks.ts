import { readNodes } from '../protocol/flat-tree.js';
import type { Absent, TreeAnswer } from '../protocol/flat-tree.js';
import type { Asked, AskedOfProject, Entry, FromRunner, ProjectList, ToRunner } from '../protocol/runner-messages.js';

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
    if (parent !== null) made[parent]?.children.push(node);
    return node;
  });
  return { language: answer.language, root: nodes[0] ?? null, absent: null };
}

export interface Call {
  of: Entry;
  ended: boolean;
  asks: Promise<unknown>[];
}

type Answered = (ToRunner & { kind: 'answer' })['value'];

const answers = new Map<number, (value: Answered) => void>();
let asked = 0;

interface Asking {
  send: (message: FromRunner) => void;
  read: (value: Answered) => unknown;
}

function asking(what: Asked, call: Call, { send, read }: Asking): () => Promise<unknown> {
  let answer: Promise<unknown> | null = null;
  return () => {
    if (call.ended) return Promise.reject(new Error(`${what}() was called after its call of ${call.of} ended`));
    if (answer === null) {
      const id = asked++;
      answer = new Promise<Answered>((resolve) => answers.set(id, resolve)).then(read);
      call.asks.push(answer);
      send({ kind: 'ask', id, what });
    }
    return answer;
  };
}

export function readersOf(call: Call, send: Asking['send']): { tree(): Promise<unknown>; uses(): Promise<unknown> } {
  return {
    tree: asking('tree', call, { send, read: (value) => ('tree' in value ? treeOf(value) : value) }),
    uses: asking('uses', call, { send, read: (value) => value }),
  };
}

// A line ends as in the lines of a file that a rule judges.
function linesIn(text: string): string[] {
  const lines = text === '' ? [] : text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function readAnswer(value: Answered): unknown {
  if (!('text' in value)) return value;
  const { text, absent } = value;
  return { text, absent, get lines() { return text === null ? null : linesIn(text); } };
}

export interface ProjectCall {
  ended: boolean;
  // The asks on their way. An answer that came is let go, so what a rule does not keep of a file is gone.
  going: Map<string, Promise<unknown>>;
}

interface AskingProject {
  list: ProjectList;
  call: ProjectCall;
  send: (message: FromRunner) => void;
  is: (path: string, typeId: string) => boolean;
}

function askProject({ call, send }: AskingProject, what: AskedOfProject, at: number): Promise<unknown> {
  if (call.ended) return Promise.reject(new Error(`${what}() was called after its call of check ended`));
  const key = `${what} ${at}`;
  const same = call.going.get(key);
  if (same !== undefined) return same;
  const id = asked++;
  const answer = new Promise<Answered>((resolve) => answers.set(id, resolve)).then((value) => {
    call.going.delete(key);
    if (what === 'read') return readAnswer(value);
    return 'tree' in value ? treeOf(value) : value;
  });
  call.going.set(key, answer);
  send({ kind: 'ask', id, what, at });
  return answer;
}

// The functions are getters of the class, so a list of a hundred thousand files holds none of them and a rule can still take one out of its file.
class ProjectFile {
  readonly path: string;
  readonly type: string | null;
  readonly #asking: AskingProject;
  readonly #at: number;

  // Every rule of a runner gets files of this one class, so a rule that replaced its read() would answer for the next.
  static {
    Object.freeze(this.prototype);
    Object.freeze(this);
  }

  constructor(asking: AskingProject, at: number) {
    const { paths, ids, typeAt } = asking.list;
    this.#asking = asking;
    this.#at = at;
    this.path = paths[at] ?? '';
    this.type = ids[typeAt[at] ?? -1] ?? null;
  }

  get is() {
    return (typeId: string) => this.#asking.is(this.path, typeId);
  }

  get read() {
    return () => askProject(this.#asking, 'read', this.#at);
  }

  get tree() {
    return () => askProject(this.#asking, 'tree', this.#at);
  }

  get uses() {
    return () => askProject(this.#asking, 'uses', this.#at);
  }
}

export function projectFiles(asking: AskingProject): ProjectFile[] {
  return asking.list.paths.map((_, at) => new ProjectFile(asking, at));
}

export function settleAsk(id: number, value: Answered): void {
  answers.get(id)?.(value);
  answers.delete(id);
}

export function forgetAsks(): void {
  answers.clear();
}
