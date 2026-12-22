import type { ReadersDoor, ReadOutcome, ScriptView } from '../../../core/doors/readers.js';
import type { UsesRead } from '../../../core/judgement/judge.js';
import { listInForce } from '../../../core/law/may-use.js';
import type { Read, TypedFile } from '../../../core/law/typing.js';
import { Stop } from '../../../core/report/errors.js';
import { USES_FILE_BYTES } from '../../../core/report/limits.js';
import { LAW } from '../../../core/report/paths.js';
import { count, mib } from '../../../core/text/numbers.js';
import { comparePaths } from '../../../core/text/order.js';
import { judgeUses } from '../../../core/uses/judge-uses.js';
import type { Target } from '../../../core/uses/judge-uses.js';
import { notRead } from '../../../core/uses/not-read.js';
import type { PortionFile } from './texts.js';

export interface UsesToRead {
  toRead: { path: string; view: ScriptView | null }[];
  unread: TypedFile[];
}

export function usesToRead(readers: ReadersDoor, files: string[], judged: PortionFile[]): UsesToRead {
  const siblings = readers.siblingsOf(files);
  const out: UsesToRead = { toRead: [], unread: [] };
  for (const file of judged) {
    if (listInForce(file.type) === null) continue;
    const reader = readers.readerOf(file.path, file.text, siblings);
    if (reader.reader) out.toRead.push({ path: file.path, view: reader.view });
    else out.unread.push(file);
  }
  return out;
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
  root: string;
  files: string[];
  read: Read;
  typed: TypedFile[];
  run: PortionFile[];
  changed: Set<string>;
  cacheWrites?: boolean;
}

type Skipped = Exclude<ReadOutcome, { error: unknown }>['skipped'][number];

function skippedMessage({ bytes, uses }: Skipped): string {
  const size = `the file holds ${count(bytes)} bytes, more than the ${mib(USES_FILE_BYTES)} a file whose uses are read may hold`;
  return uses ? `its uses are not read: ${size}` : `the uses of it are not judged: it is read for what it declares, and ${size}`;
}

export async function readTheUses(readers: ReadersDoor, asked: UsesAsked): Promise<UsesRead> {
  const { root, files, read, typed, run, changed, cacheWrites } = asked;
  const { toRead, unread } = usesToRead(readers, files, run);
  const out: UsesRead = { forbidden: [], notRead: [], unresolved: [], tooLarge: [] };
  out.notRead = notRead(unread.map(({ path, type }) => ({ path, type, debt: !changed.has(path) })));
  if (toRead.length === 0) return out;

  const typeOf = new Map(typed.map(({ path, type }) => [path, type]));
  const { bytes, ownerOf } = readers.ownersOf(files, read, typed);
  const outcome = await readers.readUses({ root, files, bytes, ownerOf, read: toRead, cacheWrites });
  if ('error' in outcome) throw new Stop([outcome.error]);
  for (const skipped of outcome.skipped) {
    out.tooLarge.push({ file: skipped.path, message: skippedMessage(skipped), type: typeOf.get(skipped.path)?.id ?? '' });
  }

  const targetOf = (path: string): Target => {
    const type = typeOf.get(path);
    if (type !== undefined) return { kind: 'typed', type };
    return ownerOf(path) === '#binary' ? { kind: 'binary' } : { kind: 'untyped' };
  };
  for (const { path, type } of run) {
    const found = outcome.uses.get(path);
    if (found === undefined) continue;
    const judged = judgeUses(path, type, found, targetOf);
    for (const item of judged.forbidden) out.forbidden.push(item);
    for (const item of judged.unresolved) out.unresolved.push({ ...item, debt: !changed.has(path) });
  }
  out.unresolved.sort((a, b) => comparePaths(a.file, b.file) || a.line - b.line || comparePaths(a.what, b.what));
  return out;
}

export function usesFindings({ forbidden, unresolved, notRead: unread, tooLarge }: UsesRead): { file: string; message: string }[] {
  return [
    ...forbidden,
    ...unresolved.map(({ file, what }) => ({ file, message: what })),
    ...unread.map(({ message }) => ({ file: LAW, message })),
    ...tooLarge,
  ];
}
