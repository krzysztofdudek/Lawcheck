import type { FlatTree, TreeAnswer } from '../../protocol/flat-tree.js';
import type { RuleFileText } from '../../core/doors/readers.js';

// A tree depends on the path and the text of its file and on nothing of the rule that asks, so one parse serves every rule of the run.
export class KeptTrees {
  full = false;
  private readonly trees = new Map<string, { text: string; answer: TreeAnswer }>();
  private bytes = 0;

  constructor(
    private bound: number,
    private readonly onFirst: () => void,
  ) {}

  get(file: RuleFileText): TreeAnswer | undefined {
    const held = this.trees.get(file.path);
    return held !== undefined && held.text === file.text ? held.answer : undefined;
  }

  keep(file: RuleFileText, language: string, flat: FlatTree): TreeAnswer {
    const { trees } = this;
    const answer: TreeAnswer = { language, tree: flat, absent: null };
    if (trees.has(file.path)) return answer;
    if (this.bytes + flat.nodes.byteLength > this.bound) {
      this.full = true;
      return answer;
    }
    if (trees.size === 0) this.onFirst();
    trees.set(file.path, { text: file.text, answer });
    this.bytes += flat.nodes.byteLength;
    return answer;
  }

  giveUp(): void {
    this.bound = 0;
    this.full = true;
    this.bytes = 0;
    this.trees.clear();
  }
}
