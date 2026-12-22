import { extname } from 'node:path';
import { Stop } from '../../core/report/errors.js';
import { isLarge, PARSE_THREAD_BYTES, treeMemoryBound } from '../../core/report/limits.js';
import { flatten } from '../../parser/tree.js';
import type { FlatTree, TreeAnswer } from '../../protocol/flat-tree.js';
import { cores, memoryTotal, spare } from '../machine/capacity.js';
import { GRAMMARS } from '../own-files/package.js';
import { languageBesideEnding, readerOf } from './choose-reader.js';
import type { ScriptView, RuleFileText } from '../../core/doors/readers.js';
import { collectGarbage } from './collect-garbage.js';
import { KeptTrees } from './kept-trees.js';
import { ALONE, ParsePool } from './parse-pool.js';
import type { Reading } from './rule-asks.js';
import { RUNES } from './runes.js';
import type { Host } from './runes.js';

const AHEAD = 32;
const POOL_FROM = 8;
// The most threads the pool has, on any machine: each holds a JavaScript realm and the grammars it loaded, which count toward the memory the run may hold.
const POOL_THREADS = 4;

// The trees the rules of a run ask for. A rule that asks for the tree of one of its files will most likely ask for the next ones, so a pool of threads parses those ahead, several at once, and every rule of the run takes them from there. The pool starts only when POOL_FROM files or more are left to parse, so the check of a few files starts no thread, and it parses nothing ahead once the kept trees have reached their bound. Only the readers of this package cross to a thread, so a run with other readers parses in its turn, and so does a run that has one processor.
export class TreeReads {
  private readonly grammarDir: string;
  private kept: KeptTrees;
  private pool: ParsePool | null;
  private readonly newPool: () => ParsePool | null;
  private readonly newKept: () => KeptTrees;
  private parsing = new Map<string, { text: string; answer: Promise<TreeAnswer> }>();
  private host: Host | null = null;
  private gaveBack = false;

  constructor(private readonly reading: Reading) {
    const { input, runes } = reading;
    const { record } = input;
    const room = spare();
    this.grammarDir = input.grammarDir ?? GRAMMARS;
    const hold = () => void record.holding(this.release);
    const bound = input.treeBytes ?? Math.min(treeMemoryBound(memoryTotal()), Math.floor(room / 4));
    this.newKept = () => new KeptTrees(this.gaveBack ? 0 : bound, hold);
    this.kept = this.newKept();
    const threads = input.threads ?? Math.min(cores(), Math.floor(room / 4 / PARSE_THREAD_BYTES));
    const { grammarDir } = this;
    const size = Math.min(threads, POOL_THREADS);
    this.newPool = () => (runes === RUNES && threads > 1 ? new ParsePool({ grammarDir, size, record, onStart: hold }) : null);
    this.pool = this.newPool();
  }

  forRule(bound: RuleFileText[], asker: string | undefined): (file: RuleFileText) => Promise<TreeAnswer> {
    let places: Map<string, number> | null = null;
    return async (file) => {
      const held = this.kept.get(file);
      if (held !== undefined) return held;
      if (this.pool === null || this.pool.ended || isLarge(file.text)) return this.inTurn(file, asker);
      places ??= new Map(bound.map((one, at) => [one.path, at]));
      const files = this.ahead(file, bound, places.get(file.path) ?? bound.length);
      if (files.length < POOL_FROM && !this.pool.knows(file.path) && !this.parsing.has(file.path)) return this.inTurn(file, asker);
      const [own] = files.map((one) => this.pooled(one, asker));
      return own!;
    };
  }

  // The thread that watches reads the memory of the whole process, and the kept trees and the threads of the pool are all the reader can give back of it. A run that kept trees again would come near the limit again, so from then on each file is parsed for the rule that asks.
  private readonly release = async (): Promise<void> => {
    this.gaveBack = true;
    this.kept.giveUp();
    await this.pool?.end();
    collectGarbage();
  };

  // A large file takes much of what the run may hold, so what the portion before it left goes first. The files after it get threads again, unless the run has come near its memory.
  async makeRoom(): Promise<void> {
    await this.pool?.end();
    if (!this.gaveBack) this.pool = this.newPool();
    collectGarbage();
  }

  // The threads stay for the next portion. A file parsed ahead that no rule came to ask for may still be on its way, and it ends in the trees that are let go here.
  letGo(): void {
    this.kept = this.newKept();
    this.parsing = new Map();
  }

  private parsable(file: RuleFileText): TreeAnswer | ScriptView {
    const reader = readerOf(file.path, file.text, this.reading.siblings, this.reading.runes);
    if (!reader.reader || reader.view === null) return { language: null, tree: null, absent: 'no-reader' };
    return reader.view;
  }

  private inTurn(file: RuleFileText, asker: string | undefined): Promise<TreeAnswer> {
    return this.reading.turns.take(() => this.parse(file, asker));
  }

  private async parse(file: RuleFileText, asker: string | undefined): Promise<TreeAnswer> {
    const held = this.kept.get(file);
    if (held !== undefined) return held;
    const view = this.parsable(file);
    if ('absent' in view) return view;
    try {
      const flat = await this.flatTree(file, view, `reading the tree of ${file.path}${asker === undefined ? '' : ` for ${asker}`}`);
      if (flat !== null) return this.kept.keep(file, view.language, flat);
    } catch (error) {
      if (error instanceof Stop) throw error;
      // A rule is promised reader-failed when the parser fails, and the parser's words are no part of that promise.
    }
    return { language: view.language, tree: null, absent: 'reader-failed' };
  }

  private flatTree({ path }: RuleFileText, view: ScriptView, what: string): Promise<FlatTree | null> {
    const { own, runes, input } = this.reading;
    if (own !== null && isLarge(view.content)) return own.tree({ what, file: path, view });
    this.host ??= runes.createHost(this.grammarDir);
    input.record.step(what, path);
    return this.host.withParsedFile(view.parsePath, view.content, flatten, languageBesideEnding(view));
  }

  private pooled(file: RuleFileText, asker: string | undefined): Promise<TreeAnswer> {
    const { parsing, kept } = this;
    const going = parsing.get(file.path);
    if (going !== undefined && going.text === file.text) return going.answer;
    const view = this.parsable(file);
    if ('absent' in view) return Promise.resolve(view);
    const parsed = this.pool!.parse(view.parsePath, view.content, languageBesideEnding(view));
    const answer = parsed.then((flat): TreeAnswer | Promise<TreeAnswer> => {
      if (parsing.get(file.path)?.answer === answer) parsing.delete(file.path);
      if (flat === ALONE) return this.inTurn(file, asker);
      return flat === null ? { language: view.language, tree: null, absent: 'reader-failed' } : kept.keep(file, view.language, flat);
    });
    // A failed parse reaches every rule that asks for the tree; a file no rule asks for again must not end the run as a rejection nobody handled.
    answer.catch(() => undefined);
    if (going === undefined) parsing.set(file.path, { text: file.text, answer });
    return answer;
  }

  // Only files with the ending of the file asked for are parsed ahead, so the pool starts for a language that has many files to parse and a thread loads no grammar for a few files of another one.
  private ahead(file: RuleFileText, list: RuleFileText[], at: number): RuleFileText[] {
    const out = [file];
    if (this.kept.full) return out;
    const ending = extname(file.path);
    for (let next = at + 1; next < list.length && out.length < AHEAD; next++) {
      const other = list[next]!;
      if (extname(other.path) === ending && this.kept.get(other) === undefined && !this.parsing.has(other.path)) out.push(other);
    }
    return out;
  }
}
