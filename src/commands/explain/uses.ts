import type { DiskDoor } from '../../core/doors/disk.js';
import { languageOf } from '../../core/law/law.js';
import type { TypeDef } from '../../core/law/law.js';
import { walkPath } from '../../core/law/typing.js';
import { Stop, usage } from '../../core/report/errors.js';
import { listUses } from '../../core/uses/judge-uses.js';
import type { ListedUse, Target } from '../../core/uses/judge-uses.js';
import { decode, isBinary } from '../../core/text/lines.js';
import { present } from '../../core/text/present.js';
import type { UsesOfFile } from '../../output/explain-uses.js';
import { isBehindLink, kindOfNamed, namedPath } from '../../steps/opening/named-path.js';
import { openLaw } from '../../steps/opening/open-law.js';
import { bytesOf, typeAll } from '../../steps/opening/work-files.js';
import type { CommandContext } from '../../steps/running/command.js';
import { chainOf } from './typed.js';

function requireReadable(disk: DiskDoor, root: string, path: string, word: string): void {
  const kind = kindOfNamed(disk, root, path, word);
  if (kind === null) throw usage(`the file '${word}' does not exist, so it has no uses`);
  if (kind === 'folder') throw usage(`explain --uses takes a file, and '${word}' is a folder`);
  if (kind !== 'file' || isBehindLink(disk, root, path)) throw usage(`'${word}' is no regular file, so Lawcheck reads no uses of it`);
}

// Read as check reads them: every file is typed, because the type of each file a use reaches decides the verdict.
export async function usesAnswer({ cwd, tools }: CommandContext, word: string): Promise<UsesOfFile> {
  const opened = openLaw(tools, { cwd });
  const { root, law, listed, files, read } = opened;
  const path = namedPath({ tools, root, cwd, listed, word });
  requireReadable(tools.disk, root, path, word);
  if (!listed.has(path)) throw usage(`git ignores '${word}', so Lawcheck never reads it`);
  const bytes = bytesOf(read, path);
  if (isBinary(bytes)) throw usage(`'${word}' is binary, so Lawcheck reads no uses of it`);
  const text = decode(bytes);
  const { typed } = typeAll(tools, opened);
  const typeOf = new Map(typed.map((file) => [file.path, file.type]));
  const type = typeOf.get(path) ?? null;
  const declared = type === null ? null : (languageOf(type)?.language ?? null);
  const reader = tools.readers.readerOf(path, text, tools.readers.siblingsOf(files), declared);
  const ignored = law.ignored.matches(path) || walkPath(law.types, path, text).stop.length > 1;
  const known = { path, type, chain: type === null ? [] : chainOf(type), ignored };
  if (!reader.reader) return { ...known, read: false, language: null, uses: [] };
  const open = tools.readers.open({ root, files, read, typed, cacheWrites: false });
  open.expectUses([path]);
  const outcome = await open.uses([{ path, view: reader.view }]);
  if ('error' in outcome) throw new Stop([outcome.error]);
  const targetOf = (file: string): Target => {
    const found: TypeDef | undefined = typeOf.get(file);
    if (found !== undefined) return { kind: 'typed', type: found };
    return open.ownerOf(file) === '#binary' ? { kind: 'binary' } : { kind: 'untyped' };
  };
  const uses: ListedUse[] = listUses(path, type, present(outcome.uses.get(path)), targetOf);
  return { ...known, read: true, language: reader.view?.language ?? null, uses };
}
