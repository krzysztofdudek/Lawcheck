import type { StepRecordDoor } from '../../../core/doors/machine.js';
import type { TypeDef } from '../../../core/law/law.js';
import type { Read, TypedFile } from '../../../core/law/typing.js';
import { decode, splitLines } from '../../../core/text/lines.js';
import { bytesOf } from '../../opening/work-files.js';

export interface PortionFile extends TypedFile {
  text: string;
  lines: string[];
}

// The lines are split again on each use, so a portion holds the text of a file once.
class LinedFile implements PortionFile {
  constructor(
    readonly path: string,
    readonly type: TypeDef,
    readonly rules: string[],
    readonly text: string,
  ) {}

  get lines(): string[] {
    return splitLines(this.text);
  }
}

export function textsOf(record: StepRecordDoor, read: Read, files: TypedFile[]): PortionFile[] {
  return files.map(({ path, type, rules }) => {
    record.step(`reading ${path}`);
    return new LinedFile(path, type, rules, decode(bytesOf(read, path)));
  });
}
