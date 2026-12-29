import type { ReadersDoor, RuleFileText, ToReadForUses } from '../../../core/doors/readers.js';
import type { UsesRead } from '../../../core/judgement/judge.js';
import { listInForce } from '../../../core/law/may-use.js';
import { languageOf } from '../../../core/law/law.js';
import type { TypeDef } from '../../../core/law/law.js';
import type { TypedFile } from '../../../core/law/typing.js';
import { Stop } from '../../../core/report/errors.js';
import { LAW } from '../../../core/report/paths.js';
import { comparePaths } from '../../../core/text/order.js';
import { judgeUses } from '../../../core/uses/judge-uses.js';
import type { Target } from '../../../core/uses/judge-uses.js';
import { isData, notRead } from '../../../core/uses/not-read.js';
import type { NotRead, Unread } from '../../../core/uses/not-read.js';
import type { RuleView } from './script-view.js';
import type { PortionFile } from './texts.js';

type Restricted = Pick<TypedFile, 'path' | 'type'>;

// The files of code under a may_use list that no reader takes, which their names tell.
export function unreadOf<F extends Restricted>(readers: ReadersDoor, files: string[], judged: F[], data: string[] | null): F[] {
  const siblings = readers.siblingsOf(files);
  const isRead = ({ path, type }: F) => readers.readerOf(path, '', siblings, languageOf(type)?.language).reader;
  return judged.filter((file) => listInForce(file.type) !== null && !isData(file.path, data) && !isRead(file));
}

export function usesToRead(readers: ReadersDoor, files: string[], judged: PortionFile[]): ToReadForUses[] {
  const siblings = readers.siblingsOf(files);
  return judged.flatMap(({ path, type, text }) => {
    if (listInForce(type) === null) return [];
    const reader = readers.readerOf(path, text, siblings, languageOf(type)?.language);
    return reader.reader ? [{ path, view: reader.view }] : [];
  });
}

export interface LanguageRead {
  read: boolean;
  language: string | null;
  // The type that names the language, where the name of the file shows none.
  from: string | null;
}

export function languageRead(readers: ReadersDoor, files: string[], type: TypeDef, { path, text }: RuleFileText): LanguageRead {
  const siblings = readers.siblingsOf(files);
  const declared = languageOf(type);
  const reader = readers.readerOf(path, text, siblings, declared?.language);
  if (!reader.reader) return { read: false, language: null, from: null };
  const from = declared !== null && !readers.readerOf(path, text, siblings).reader ? declared.from.id : null;
  return { read: true, language: reader.view?.language ?? null, from };
}

export interface UsesAsked {
  view: RuleView;
  typed: TypedFile[];
  // Every file the run judges, and those of them in the change.
  run: Restricted[];
  changed: Set<string>;
  // The endings of 'data' of the law.
  data: string[] | null;
}

// Judges the uses of a run by may_use, one portion after another.
export class UsesOfRun {
  private readonly typeOf: Map<string, TypeDef>;
  private left: NotRead[];
  private readonly inPart: Unread[] = [];

  constructor(
    private readonly readers: ReadersDoor,
    private readonly asked: UsesAsked,
  ) {
    const { view, typed, run, changed, data } = asked;
    this.typeOf = new Map(typed.map(({ path, type }) => [path, type]));
    this.left = notRead(unreadOf(readers, view.files, run, data).map(({ path, type }) => ({ path, type, debt: !changed.has(path) })));
  }

  // Called before the rules of the portion run.
  expect(portion: PortionFile[]): void {
    this.asked.view.reader.expectUses(portion.filter(({ type }) => listInForce(type) !== null).map(({ path }) => path));
  }

  async judge(portion: PortionFile[], isLast = true): Promise<UsesRead> {
    const out = await this.judged(portion);
    // Which files are read in part is known only once each is read, so the last portion brings those of the whole run.
    if (isLast) out.notRead = [...out.notRead, ...notRead(this.inPart)];
    return out;
  }

  private async judged(portion: PortionFile[]): Promise<UsesRead> {
    const { view, changed } = this.asked;
    // One warning stands for all files of a type, so the first portion brings those of the whole run.
    const out: UsesRead = { forbidden: [], notRead: this.left, unresolved: [] };
    this.left = [];
    const toRead = usesToRead(this.readers, view.files, portion);
    if (toRead.length === 0) return out;
    const outcome = await view.reader.uses(toRead);
    if ('error' in outcome) throw new Stop([outcome.error]);
    for (const { path, type } of portion) {
      const found = outcome.uses.get(path);
      if (found === undefined) continue;
      const why = outcome.inPart.get(path);
      if (why !== undefined) this.inPart.push({ path, type, debt: !changed.has(path), why });
      const judged = judgeUses(path, type, found, this.targetOf);
      for (const item of judged.forbidden) out.forbidden.push(item);
      for (const item of judged.unresolved) out.unresolved.push({ ...item, debt: !changed.has(path) });
    }
    out.unresolved.sort((a, b) => comparePaths(a.file, b.file) || a.line - b.line || comparePaths(a.what, b.what));
    return out;
  }

  private readonly targetOf = (path: string): Target => {
    const type = this.typeOf.get(path);
    if (type !== undefined) return { kind: 'typed', type };
    return this.asked.view.reader.ownerOf(path) === '#binary' ? { kind: 'binary' } : { kind: 'untyped' };
  };
}

export function usesFindings({ forbidden, unresolved, notRead: unread }: UsesRead): { file: string; message: string }[] {
  return [
    ...forbidden,
    ...unresolved.map(({ file, what }) => ({ file, message: what })),
    ...unread.map(({ message }) => ({ file: LAW, message })),
  ];
}
