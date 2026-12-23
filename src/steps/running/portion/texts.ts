import type { StepRecordDoor } from '../../../core/doors/machine.js';
import type { TypeDef } from '../../../core/law/law.js';
import type { Read } from '../../../core/law/typing.js';
import { decode, splitLines } from '../../../core/text/lines.js';
import { HEAVY_BYTES, PORTION_BYTES } from '../../../core/report/limits.js';
import { bytesOf } from '../../opening/work-files.js';

// Only a test changes it: no option, variable or file a user controls reaches it.
export const PORTION = { bytes: PORTION_BYTES };

// A file to judge. Its type is null only where a rule is tried on a file no type takes.
export interface Judged<Type extends TypeDef | null = TypeDef> {
  path: string;
  type: Type;
  rules: string[];
}

export interface PortionFile<Type extends TypeDef | null = TypeDef> extends Judged<Type> {
  text: string;
  lines: string[];
}

// The lines are split again on each use, so a portion holds the text of a file once.
class LinedFile<Type extends TypeDef | null> implements PortionFile<Type> {
  constructor(
    readonly path: string,
    readonly type: Type,
    readonly rules: string[],
    readonly text: string,
  ) {}

  get lines(): string[] {
    return splitLines(this.text);
  }
}

// One state of the repository, whose texts a portion is read from. letGo drops what was read for a portion beside its texts.
export interface Source {
  read: Read;
  letGo(): void;
}

interface Tools {
  record: StepRecordDoor;
  source: Source;
}

// Hands the work the files in their order, a portion at a time: as many as fit its size, and at least one, so a larger file is a portion of its own. So is each file over 1 MiB, or a run that ends for its memory could not say which of two took it. No files are one portion too, since a run with nothing to judge still takes its steps. What the work keeps must hold no part of a text, or the text stays with it.
export async function inPortions<Type extends TypeDef | null>(
  { record, source }: Tools,
  files: Judged<Type>[],
  work: (portion: PortionFile<Type>[], isLast: boolean) => Promise<void> | void,
): Promise<void> {
  let at = 0;
  do {
    const { portion, next } = nextPortion({ record, source }, files, at);
    at = next;
    try {
      await work(portion, next >= files.length);
    } finally {
      source.letGo();
    }
  } while (at < files.length);
}

// The cut goes by the size a source knows before it reads the file, so a very large file is not held beside the portion before it. Where a source knows none, the file that no longer fits is read again with its own portion.
function nextPortion<Type extends TypeDef | null>({ record, source }: Tools, files: Judged<Type>[], from: number) {
  const portion: PortionFile<Type>[] = [];
  let bytes = 0;
  let isLong = false;
  const fits = (size: number) => portion.length === 0 || (!isLong && size <= HEAVY_BYTES && bytes + size <= PORTION.bytes);
  for (const [index, { path, type, rules }] of files.slice(from).entries()) {
    record.step(`reading ${path}`, path);
    const next = from + index;
    const { sizeOf } = source.read;
    if (portion.length > 0 && sizeOf !== undefined && !fits(bytesOf(sizeOf, path))) return { portion, next };
    const read = bytesOf(source.read, path);
    if (!fits(read.length)) return { portion, next };
    bytes += read.length;
    isLong = read.length > HEAVY_BYTES;
    portion.push(new LinedFile(path, type, rules, decode(read)));
  }
  return { portion, next: files.length };
}
