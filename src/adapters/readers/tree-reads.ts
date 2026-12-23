import { extname } from 'node:path';
import { isLarge, treeMemoryBound } from '../../core/report/limits.js';
import { partsIn } from '../../parser/found-in.js';
import type { Parts } from '../../parser/found-in.js';
import type { Wanted } from '../../protocol/parse-thread.js';
import type { FlatTree, TreeAnswer } from '../../protocol/flat-tree.js';
import { memoryTotal, spare } from '../machine/capacity.js';
import { GRAMMARS } from '../own-files/package.js';
import { jobOf, readerOf } from './choose-reader.js';
import type { ScriptView, RuleFileText } from '../../core/doors/readers.js';
import type { Given } from './founds.js';
import { KeptTrees } from './kept-trees.js';
import { ALONE, POOL_CHARS } from './parse-pool.js';
import type { ParsePool } from './parse-pool.js';
import type { Reading } from './rule-asks.js';
import type { Host } from './runes.js';
import { AHEAD, POOL_FROM } from './threads.js';
import { requireParser } from './unreadable.js';

interface Here {
  what: string;
  file: RuleFileText;
  view: ScriptView;
  wanted: Wanted | undefined;
}

type Parse<G> = (wanted: Wanted | undefined) => Promise<G>;

// The trees the rules of a run ask for. A rule that asks for the tree of one of its files will most likely ask for the next ones, so a pool of threads parses those ahead, several at once, and every rule of the run takes them from there. The pool starts only when POOL_FROM files or more are left to parse, so the check of a few files starts no thread, and it parses nothing ahead once the kept trees have reached their bound. A run that has no threads parses in its turn.
export class TreeReads {
  private kept: KeptTrees;
  private readonly newKept: () => KeptTrees;
  private parsing = new Map<string, { text: string; answer: Promise<TreeAnswer> }>();
  private host: Host | null = null;
  private gaveBack = false;

  constructor(
    private readonly reading: Reading,
    onKept: () => void,
  ) {
    const bound = reading.input.treeBytes ?? Math.min(treeMemoryBound(reading.input.record.memory().bound), Math.floor(spare() / 4));
    this.newKept = () => new KeptTrees(this.gaveBack ? 0 : bound, onKept);
    this.kept = this.newKept();
  }

  forRule(bound: RuleFileText[], asker: string | undefined): (file: RuleFileText) => Promise<TreeAnswer> {
    let places: Map<string, number> | null = null;
    return async (file) => {
      const held = this.kept.get(file);
      if (held !== undefined) return held;
      const pool = this.reading.threads?.pool ?? null;
      if (pool === null || file.text.length > POOL_CHARS) return this.inTurn(file, asker);
      places ??= new Map(bound.map((one, at) => [one.path, at]));
      const files = this.ahead(file, bound, places.get(file.path) ?? bound.length);
      if (files.length < POOL_FROM && !pool.knows(file.path) && !this.parsing.has(file.path)) return this.inTurn(file, asker);
      const [own] = files.map((one) => this.pooled(pool, one, asker));
      return own!;
    };
  }

  // A run that kept trees again would come near its memory again, so from then on each file is parsed for the rule that asks.
  giveUp(): void {
    this.gaveBack = true;
    this.kept.giveUp();
  }

  // The threads stay for the next portion. A file parsed ahead that no rule came to ask for may still be on its way, and it ends in the trees that are let go here.
  letGo(): void {
    this.kept = this.newKept();
    this.parsing = new Map();
  }

  private parsable(file: RuleFileText): TreeAnswer | ScriptView {
    const { siblings, runes, input } = this.reading;
    const reader = readerOf(file.path, file.text, siblings, { declared: input.languageOf?.(file.path), runes });
    if (!reader.reader || reader.view === null) return { language: null, tree: null, absent: 'no-reader' };
    return reader.view;
  }

  private inTurn(file: RuleFileText, asker: string | undefined, isAlone = false): Promise<TreeAnswer> {
    return this.reading.turns.take(() => this.parse(file, asker, isAlone));
  }

  private async parse(file: RuleFileText, asker: string | undefined, isAlone: boolean): Promise<TreeAnswer> {
    const held = this.kept.get(file);
    if (held !== undefined) return held;
    const view = this.parsable(file);
    if ('absent' in view) return view;
    const what = `reading the tree of ${file.path}${asker === undefined ? '' : ` for ${asker}`}`;
    const { threads } = this.reading;
    const isOwn = threads !== null && (isLarge(view.content) || (isAlone && threads.pool !== null));
    const { tree } = await this.withFound<Given>(file, view, (wanted) => {
      return isOwn ? threads.own.read({ what, file: file.path, view, tree: true, wanted }) : this.here({ what, file, view, wanted });
    });
    return this.answered(this.kept, file, view.language, tree);
  }

  // A rule is promised reader-failed when the parser fails, and the parser's words are no part of that promise.
  private answered(kept: KeptTrees, file: RuleFileText, language: string, flat: FlatTree | null): TreeAnswer {
    return flat === null ? { language, tree: null, absent: 'reader-failed' } : kept.keep(file, language, flat);
  }

  private async here({ what, file, view, wanted }: Here): Promise<Parts> {
    const { runes, input } = this.reading;
    this.host ??= runes.createHost(input.grammarDir ?? GRAMMARS);
    input.record.step(what, file.path);
    return requireParser(await partsIn(this.host, runes, jobOf(view, { tree: true, wanted })), what, file.path);
  }

  // The parse of a file whose uses the run will read gives them too, and they are held for whoever asks for them.
  private async withFound<G extends Given | typeof ALONE>(file: RuleFileText, view: ScriptView, parse: Parse<G>): Promise<G> {
    const { founds } = this.reading;
    const wanted = founds.wantedBeside(file.path, view);
    const parsed = parse(wanted);
    if (wanted === undefined) return parsed;
    const held = founds.hold(wanted, view.content, parsed);
    const given = await parsed;
    if (given === ALONE) founds.giveUp(file.path, held);
    return given;
  }

  private pooled(pool: ParsePool, file: RuleFileText, asker: string | undefined): Promise<TreeAnswer> {
    const { parsing, kept } = this;
    const going = parsing.get(file.path);
    if (going !== undefined && going.text === file.text) return going.answer;
    const view = this.parsable(file);
    if ('absent' in view) return Promise.resolve(view);
    const parsed = this.withFound(file, view, (wanted) => pool.parse(jobOf(view, { tree: true, wanted })));
    // A file the pool gave up counts as on its way until it is parsed alone, or the next ask would send it to the pool again.
    const answer = parsed.then(async (given): Promise<TreeAnswer> => {
      const tree = given === ALONE ? await this.inTurn(file, asker, true) : this.answered(kept, file, view.language, given.tree);
      if (parsing.get(file.path)?.answer === answer) parsing.delete(file.path);
      return tree;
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
      const isShort = other.text.length <= POOL_CHARS;
      if (isShort && extname(other.path) === ending && this.kept.get(other) === undefined && !this.parsing.has(other.path)) out.push(other);
    }
    return out;
  }
}
