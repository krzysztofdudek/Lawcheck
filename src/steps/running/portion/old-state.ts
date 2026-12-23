import type { GitDoor } from '../../../core/doors/git.js';
import type { StepRecordDoor } from '../../../core/doors/machine.js';
import type { OpenReader, ReadersDoor } from '../../../core/doors/readers.js';
import { linesOf, movedFiles } from '../../../core/judgement/moved-files.js';
import type { FileLines } from '../../../core/judgement/moved-files.js';
import { FORBIDDEN } from '../../../core/judgement/settle.js';
import type { Law } from '../../../core/law/law.js';
import { parseLaw } from '../../../core/law/parse-law.js';
import { typeFiles } from '../../../core/law/typing.js';
import type { Read, TypedFile } from '../../../core/law/typing.js';
import { FileChanged, readError, Stop } from '../../../core/report/errors.js';
import { OLD_TEXT_BYTES } from '../../../core/report/limits.js';
import { LAW, WRITTEN } from '../../../core/report/paths.js';
import { decode } from '../../../core/text/lines.js';
import { OldTexts } from './old-texts.js';
import type { OldAsked } from './old-texts.js';
import { ruleView } from './script-view.js';
import type { RuleView } from './script-view.js';

export interface OldTools {
  git: GitDoor;
  readers: ReadersDoor;
  record: StepRecordDoor;
}

export interface StateAsked extends OldAsked {
  law: Law;
  typed: TypedFile[];
  untyped: string[];
  // False under --law and --law-from, where the law they name is the one measure of both texts.
  inWorkTree: boolean;
}

// The repository as the base had it, judged by the law of today.
export interface OldState {
  texts: OldTexts;
  // The path a file of today had, or null for a new file.
  pathOf: (path: string) => string | null;
  typed: Map<string, TypedFile>;
  untyped: Set<string>;
  // Whether the law that the base held gave one of its files a type. Null when that law cannot be read.
  hadType: (path: string) => boolean | null;
  view: RuleView;
  // The same view for may_use, which names a moved file by the path it has now.
  viewOfUses: { view: RuleView; typed: TypedFile[] };
}

function linesAt(read: Read, path: string, step: (path: string) => void): FileLines | null {
  step(path);
  try {
    if (read.startsBinary(path) || (read.sizeOf?.(path) ?? 0) > OLD_TEXT_BYTES) return null;
    const bytes = read(path);
    return bytes.length > OLD_TEXT_BYTES ? null : linesOf({ path, text: decode(bytes) });
  } catch (error) {
    if (error instanceof FileChanged) throw new Stop([readError(path, error)]);
    // A file that cannot be read is no candidate, so what is found in its other half counts as new.
    return null;
  }
}

// By the path of today, the path each moved file had. Only files the law may judge are looked at, so a check of the change and one of every file see the same ones.
function movesOf({ record }: OldTools, { typed, untyped, changed, read }: StateAsked, texts: OldTexts): Map<string, string> {
  const step = (path: string) => record.step(`reading ${path}`);
  const known = new Set(texts.files);
  const added = [...typed.map(({ path }) => path), ...untyped].filter((path) => changed.has(path) && !known.has(path));
  if (added.length === 0 || texts.deleted.length === 0) return new Map();
  const all = (from: Read, paths: string[]) => paths.map((path) => linesAt(from, path, step)).filter((lines) => lines !== null);
  const moves = movedFiles(all(read, added), all(texts.read, texts.deleted));
  return new Map(moves.map(({ from, to }) => [to, from]));
}

type LawOfBase = Law | 'none' | 'unreadable';

function lawOfBase({ git }: OldTools, { root, fork }: StateAsked, texts: OldTexts): LawOfBase {
  if (!texts.holds(LAW)) return 'none';
  const bytes = git.blobAt(root, fork, LAW);
  return (bytes === null ? null : parseLaw(decode(bytes)).law) ?? 'unreadable';
}

// A file that the types of the base overlap on, or whose text they could not test, counts as one that had a type.
function typedAtBase(law: LawOfBase, read: Read, paths: string[]): Set<string> {
  if (typeof law === 'string') return new Set();
  const { typed, overlaps, unreadable } = typeFiles(paths, law, { read, binaryAt: read.startsBinary, step: () => undefined });
  return new Set([...typed.map(({ path }) => path), ...[...overlaps, ...unreadable].map(({ file }) => file ?? '')]);
}

interface ToTypeByMove {
  moves: Map<string, string>;
  // The files of the base that the law of today gives a type.
  known: Set<string>;
  read: Read;
  lawThen: () => LawOfBase;
}

// A moved file whose old place no type takes any more, because the law moved its paths with it, is judged as the type of its new place.
function typedByMove({ typed }: StateAsked, { moves, known, read, lawThen }: ToTypeByMove): TypedFile[] {
  const today = new Map(typed.map((file) => [file.path, file]));
  const open = [...moves].flatMap(([to, from]) => {
    const file = today.get(to);
    return file === undefined || known.has(from) ? [] : [{ ...file, path: from }];
  });
  if (open.length === 0) return [];
  const taken = typedAtBase(lawThen(), read, open.map(({ path }) => path));
  return open.filter(({ path }) => taken.has(path));
}

function viewOfUses(view: RuleView, typed: TypedFile[], moves: Map<string, string>): OldState['viewOfUses'] {
  const nowOf = new Map([...moves].map(([to, from]) => [from, to]));
  const { reader } = view;
  const named = (asker: string) => (file: string) => (file === asker ? file : (nowOf.get(file) ?? file));
  const renaming: OpenReader = {
    ...reader,
    ownerOf: (path) => reader.ownerOf(moves.get(path) ?? path),
    uses: async (files) => {
      const read = await reader.uses(files);
      if ('error' in read) return read;
      const uses = new Map([...read.uses].map(([path, list]) => {
        const now = named(path);
        return [path, list.map(({ line, answer }) => {
          if (answer.kind === 'file') return { line, answer: { ...answer, file: now(answer.file) } };
          return { line, answer: answer.kind === 'outside' ? answer : { ...answer, candidates: answer.candidates.map(now) } };
        })];
      }));
      return { ...read, uses };
    },
  };
  const renamed = typed.map((file) => ({ ...file, path: nowOf.get(file.path) ?? file.path }));
  return { view: { ...view, reader: renaming }, typed: renamed };
}

// wanted names for each file what found something in it. The texts of the added and the deleted files are read only when that takes them: for a finding in an added file, or for a use, whose message names a file that may have moved.
export function oldState(tools: OldTools, asked: StateAsked, wanted: Map<string, Set<string | null>>): OldState {
  const { root, law, changed } = asked;
  const texts = new OldTexts(tools.git, asked);
  const { read } = texts;
  const known = new Set(texts.files);
  const isAsked = [...wanted].some(([path, by]) => !known.has(path) || by.has(FORBIDDEN));
  const moves = isAsked ? movesOf(tools, asked, texts) : new Map<string, string>();
  const step = (path: string) => tools.record.step(`typing ${path}`);
  const typing = typeFiles(texts.gone.filter((path) => !WRITTEN.has(path)), law, { read, binaryAt: read.startsBinary, step });
  const kept = asked.typed.filter(({ path }) => !changed.has(path));
  let then: LawOfBase | null = null;
  const lawThen = () => (then ??= lawOfBase(tools, asked, texts));
  const own = new Set(typing.typed.map(({ path }) => path));
  const typed = [...kept, ...typing.typed, ...typedByMove(asked, { moves, known: own, read, lawThen })];
  const view = ruleView(tools.readers, { root, law, files: texts.files, read, cacheWrites: false, threads: 1 }, typed);
  const letGo = () => {
    view.letGo();
    texts.letGo();
  };
  return {
    texts,
    pathOf: (path) => (known.has(path) ? path : (moves.get(path) ?? null)),
    typed: new Map(typed.map((file) => [file.path, file])),
    untyped: new Set(typing.untyped),
    hadType: (path) => (lawThen() === 'unreadable' ? null : typedAtBase(lawThen(), read, [path]).has(path)),
    view: { ...view, letGo },
    viewOfUses: viewOfUses(view, typed, moves),
  };
}
