import type { ReadersDoor, Skipped, ToReadForUses } from '../../../core/doors/readers.js';
import type { UsesRead } from '../../../core/judgement/judge.js';
import { listInForce } from '../../../core/law/may-use.js';
import type { TypeDef } from '../../../core/law/law.js';
import type { TypedFile } from '../../../core/law/typing.js';
import { Stop } from '../../../core/report/errors.js';
import { USES_FILE_BYTES } from '../../../core/report/limits.js';
import { LAW } from '../../../core/report/paths.js';
import { count, mib } from '../../../core/text/numbers.js';
import { comparePaths } from '../../../core/text/order.js';
import { judgeUses } from '../../../core/uses/judge-uses.js';
import type { Target } from '../../../core/uses/judge-uses.js';
import { notRead } from '../../../core/uses/not-read.js';
import type { NotRead } from '../../../core/uses/not-read.js';
import type { RuleView } from './script-view.js';
import type { PortionFile } from './texts.js';

type Restricted = Pick<TypedFile, 'path' | 'type'>;

// The files under a may_use list that no reader takes, which their names tell.
export function unreadOf<F extends Restricted>(readers: ReadersDoor, files: string[], judged: F[]): F[] {
  const siblings = readers.siblingsOf(files);
  return judged.filter(({ path, type }) => listInForce(type) !== null && !readers.readerOf(path, '', siblings).reader);
}

export function usesToRead(readers: ReadersDoor, files: string[], judged: PortionFile[]): ToReadForUses[] {
  const siblings = readers.siblingsOf(files);
  return judged.flatMap(({ path, type, text }) => {
    if (listInForce(type) === null) return [];
    const reader = readers.readerOf(path, text, siblings);
    return reader.reader ? [{ path, view: reader.view }] : [];
  });
}

export interface LanguageRead {
  read: boolean;
  language: string | null;
}

export function languageRead(readers: ReadersDoor, files: string[], path: string, text: string): LanguageRead {
  const reader = readers.readerOf(path, text, readers.siblingsOf(files));
  return reader.reader ? { read: true, language: reader.view?.language ?? null } : { read: false, language: null };
}

export interface UsesAsked {
  view: RuleView;
  typed: TypedFile[];
  // Every file the run judges, and those of them in the change.
  run: Restricted[];
  changed: Set<string>;
}

function skippedMessage({ bytes, uses }: Skipped): string {
  const size = `the file holds ${count(bytes)} bytes, more than the ${mib(USES_FILE_BYTES)} a file whose uses are read may hold`;
  return uses ? `its uses are not read: ${size}` : `the uses of it are not judged: it is read for what it declares, and ${size}`;
}

// Judges the uses of a run by may_use, one portion after another.
export class UsesOfRun {
  private readonly typeOf: Map<string, TypeDef>;
  // The files whose own uses the run reads; a file outside them can still be read for what it declares.
  private readonly own: Set<string>;
  private readonly told = new Set<string>();
  private left: NotRead[];

  constructor(
    private readonly readers: ReadersDoor,
    private readonly asked: UsesAsked,
  ) {
    const { view, typed, run, changed } = asked;
    this.typeOf = new Map(typed.map(({ path, type }) => [path, type]));
    this.own = new Set(run.filter(({ type }) => listInForce(type) !== null).map(({ path }) => path));
    this.left = notRead(unreadOf(readers, view.files, run).map(({ path, type }) => ({ path, type, debt: !changed.has(path) })));
  }

  async judge(portion: PortionFile[]): Promise<UsesRead> {
    const { view, changed } = this.asked;
    // One warning stands for all files of a type, so the first portion brings those of the whole run.
    const out: UsesRead = { forbidden: [], notRead: this.left, unresolved: [], tooLarge: [] };
    this.left = [];
    const toRead = usesToRead(this.readers, view.files, portion);
    if (toRead.length === 0) return out;
    const outcome = await view.reader.uses(toRead);
    if ('error' in outcome) throw new Stop([outcome.error]);
    out.tooLarge = this.tooLarge(outcome.skipped);
    for (const { path, type } of portion) {
      const found = outcome.uses.get(path);
      if (found === undefined) continue;
      const judged = judgeUses(path, type, found, this.targetOf);
      for (const item of judged.forbidden) out.forbidden.push(item);
      for (const item of judged.unresolved) out.unresolved.push({ ...item, debt: !changed.has(path) });
    }
    out.unresolved.sort((a, b) => comparePaths(a.file, b.file) || a.line - b.line || comparePaths(a.what, b.what));
    return out;
  }

  // A file read only for what it declares comes back with each portion that needs its language, and is named once; one whose own uses the run reads is named with its own portion.
  private tooLarge(skipped: Skipped[]): UsesRead['tooLarge'] {
    const named = skipped.filter(({ path, uses }) => !this.told.has(path) && (uses || !this.own.has(path)));
    for (const { path } of named) this.told.add(path);
    return named.map((one) => ({ file: one.path, message: skippedMessage(one), type: this.typeOf.get(one.path)?.id ?? '' }));
  }

  private readonly targetOf = (path: string): Target => {
    const type = this.typeOf.get(path);
    if (type !== undefined) return { kind: 'typed', type };
    return this.asked.view.reader.ownerOf(path) === '#binary' ? { kind: 'binary' } : { kind: 'untyped' };
  };
}

export function usesFindings({ forbidden, unresolved, notRead: unread, tooLarge }: UsesRead): { file: string; message: string }[] {
  return [
    ...forbidden,
    ...unresolved.map(({ file, what }) => ({ file, message: what })),
    ...unread.map(({ message }) => ({ file: LAW, message })),
    ...tooLarge,
  ];
}
