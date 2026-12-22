import { Stop } from '../../core/report/errors.js';
import type { Use } from '../../core/uses/use.js';
import { groupOf, isTooLarge, readerOf } from './choose-reader.js';
import type { ScriptView, ReadOutcome, RuleFileText, RuleUse, RuleUses } from '../../core/doors/readers.js';
import { readUses } from './read-uses.js';
import type { Reading } from './rule-asks.js';

interface Judged {
  path: string;
  view: ScriptView | null;
}

const FAILED: RuleUses = { uses: null, absent: 'reader-failed' };

function partsOf(judged: Judged[]): Judged[][] {
  const parts = new Map<string, Judged[]>();
  for (const one of judged) {
    const language = one.view?.language ?? '';
    const key = groupOf(language) ?? language;
    parts.set(key, [...(parts.get(key) ?? []), one]);
  }
  return [...parts.values()];
}

// The uses the rules of a run ask for. The first ask of a rule reads the uses of every file it judges in the run that no rule has asked for before, at once, so a name-binding group is parsed once per batch and not once per file. The uses of a file do not depend on the batch that reads them, so every rule of the run takes them from the one read that first reached the file.
export class UsesReads {
  private readonly answers = new Map<string, Promise<RuleUses>>();

  constructor(private readonly reading: Reading) {}

  forRule(bound: RuleFileText[], asker: string | undefined): (file: RuleFileText) => Promise<RuleUses> {
    let asked = false;
    return async (file) => {
      const reader = readerOf(file.path, file.text, this.reading.siblings, this.reading.runes);
      if (!reader.reader) return { uses: null, absent: 'no-reader' };
      if (reader.view !== null && isTooLarge(reader.view)) return { uses: null, absent: 'too-large' };
      if (!asked) {
        asked = true;
        this.readBound(bound, asker);
      }
      return (await this.answers.get(file.path)) ?? FAILED;
    };
  }

  private readBound(bound: RuleFileText[], asker: string | undefined): void {
    const judged = bound.filter(({ path }) => !this.answers.has(path)).flatMap((file) => this.judgedOf(file));
    if (judged.length === 0) return;
    const out = new Map<string, RuleUses>();
    const batch = this.reading.turns.take(() => this.read(judged, out, true, asker));
    for (const { path } of judged) {
      const answer = batch.then(() => out.get(path) ?? FAILED);
      // A failure of the read reaches every rule that asks for one of its files; a file no rule asks for again must not end the run as a rejection nobody handled.
      answer.catch(() => undefined);
      this.answers.set(path, answer);
    }
  }

  private judgedOf({ path, text }: RuleFileText): Judged[] {
    const reader = readerOf(path, text, this.reading.siblings, this.reading.runes);
    if (!reader.reader || (reader.view !== null && isTooLarge(reader.view))) return [];
    return [{ path, view: reader.view }];
  }

  // Reading each file alone after a failure would parse a whole name-binding group once per file, so a failure on a judged file takes that file out of the batch, and any other failure splits the batch by language or group and fails the part that shares it.
  private async read(judged: Judged[], out: Map<string, RuleUses>, split: boolean, asker: string | undefined): Promise<void> {
    let left = judged;
    while (left.length > 0) {
      const outcome = await this.outcomeOf(left, asker);
      if (!('error' in outcome)) {
        for (const [path, uses] of outcome.uses) out.set(path, { uses: uses.map((use) => this.forRules(use)), absent: null });
        return;
      }
      if (outcome.error.code === 'file-changed') throw new Stop([outcome.error]);
      const at = outcome.error.file;
      if (at === null || !left.some((one) => one.path === at)) return this.readParts(left, out, split, asker);
      out.set(at, FAILED);
      left = left.filter((one) => one.path !== at);
    }
  }

  private async readParts(left: Judged[], out: Map<string, RuleUses>, split: boolean, asker: string | undefined): Promise<void> {
    const parts = partsOf(left);
    if (!split || parts.length === 1) {
      for (const one of left) out.set(one.path, FAILED);
      return;
    }
    for (const part of parts) await this.read(part, out, false, asker);
  }

  private outcomeOf(read: Judged[], asker: string | undefined): Promise<ReadOutcome> {
    const { root, files, bytes, ownerOf, record, grammarDir, cacheWrites } = this.reading.input;
    const named = { ...(grammarDir === undefined ? {} : { grammarDir }), ...(asker === undefined ? {} : { asker }) };
    return readUses({ root, files, bytes, ownerOf, record, read, cacheWrites, ownFailures: true, ...named }, this.reading.runes);
  }

  private forRules({ line, answer }: Use): RuleUse {
    return answer.kind === 'file' ? { line, ...answer, type: this.reading.input.typeOf(answer.file) } : { line, ...answer };
  }
}
