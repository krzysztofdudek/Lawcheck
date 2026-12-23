import type { GitDoor, TreeEntry } from '../../../core/doors/git.js';
import type { Read } from '../../../core/law/typing.js';
import type { Why } from '../../../core/judgement/settle.js';
import { OLD_TEXT_BYTES } from '../../../core/report/limits.js';
import { isBinary } from '../../../core/text/lines.js';
import { comparePaths } from '../../../core/text/order.js';
import { regularFiles } from '../../opening/commit-law.js';
import { PORTION } from './texts.js';

export interface OldAsked {
  root: string;
  // The commit the change is compared with: the merge base.
  fork: string;
  // The files of today, those of them the change touches, and their reader.
  files: string[];
  changed: Set<string>;
  read: Read;
}

class NoOldText extends Error {}

// The files as the base had them. A file the change left alone is read from the disk, and the others from git, many in one call.
export class OldTexts {
  // Every file of the base, in the order of their paths, without those a sparse checkout leaves out, which the run of today does not see either.
  readonly files: string[];
  // Those of them whose text today is another one, or gone.
  readonly gone: string[];
  readonly deleted: string[];
  readonly read: Read;
  private readonly entries: Map<string, TreeEntry>;
  private readonly places: Map<string, number>;
  private readonly sizes: Map<string, number>;
  private readonly converted: Set<string>;
  private readonly binary = new Map<string, boolean>();
  private held = new Map<string, Uint8Array>();

  constructor(
    private readonly git: GitDoor,
    private readonly asked: OldAsked,
  ) {
    const { root, fork, changed, read } = asked;
    this.entries = git.treeAt(root, fork, []);
    const here = new Set(asked.files);
    this.files = this.known(regularFiles(this.entries), here).sort(comparePaths);
    this.deleted = this.files.filter((path) => !here.has(path));
    this.gone = this.files.filter((path) => !here.has(path) || changed.has(path));
    this.places = new Map(this.gone.map((path, at) => [path, at]));
    this.sizes = git.sizesOf(root, this.gone.map((path) => this.idOf(path)));
    this.converted = git.convertedPaths(root, fork, this.gone);
    const readOld = (path: string) => (this.places.has(path) ? this.bytesOf(path) : read(path));
    const startsBinary = (path: string) => (this.places.has(path) ? this.isBinary(path) : read.startsBinary(path));
    this.read = Object.assign(readOld, { startsBinary });
  }

  // A file that is left out was not deleted, so a copy of it is no move.
  private known(files: string[], here: Set<string>): string[] {
    if (files.every((path) => here.has(path))) return files;
    const marked = this.git.markedPaths(this.asked.root);
    return files.filter((path) => here.has(path) || !marked.has(path));
  }

  // Why the text of a file of the base cannot be had, or null.
  whyNot(path: string): Why | null {
    if (!this.places.has(path)) return null;
    const size = this.sizes.get(this.idOf(path));
    if (size === undefined) return 'missing';
    if (this.converted.has(path)) return 'converted';
    return size > OLD_TEXT_BYTES ? 'large' : null;
  }

  holds(path: string): boolean {
    return this.entries.has(path);
  }

  letGo(): void {
    this.held = new Map();
  }

  private idOf(path: string): string {
    return this.entries.get(path)?.id ?? '';
  }

  private isBinary(path: string): boolean {
    if (this.whyNot(path) !== null) return false;
    const known = this.binary.get(path);
    if (known !== undefined) return known;
    const found = isBinary(this.bytesOf(path));
    this.binary.set(path, found);
    return found;
  }

  private bytesOf(path: string): Uint8Array {
    if (this.whyNot(path) !== null) throw new NoOldText(`${path} has no text at the base`);
    if (!this.held.has(path)) this.fetchFrom(path);
    const bytes = this.held.get(path);
    if (bytes === undefined) throw new NoOldText(`${path} has no text at the base`);
    return bytes;
  }

  // The steps ask in the order of the paths, so the files that follow come with the one asked for, as many as a portion may hold.
  private fetchFrom(path: string): void {
    const wanted: string[] = [];
    let bytes = 0;
    for (const next of this.gone.slice(this.places.get(path))) {
      if (this.whyNot(next) !== null) continue;
      bytes += this.sizes.get(this.idOf(next)) ?? 0;
      if (wanted.length > 0 && bytes > PORTION.bytes) break;
      wanted.push(next);
    }
    const blobs = this.git.blobsById(this.asked.root, wanted.map((one) => this.idOf(one)));
    this.held = new Map();
    for (const one of wanted) {
      const blob = blobs.get(this.idOf(one));
      if (blob != null) this.held.set(one, blob);
    }
  }
}
