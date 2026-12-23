import { bytesOfName } from '../../core/text/names.js';
import { splitZ } from './git.js';
import type { Git } from './git.js';
import type { TreeEntry } from '../../core/doors/git.js';

function treeEntries(git: Git, root: string, args: string[]): Map<string, TreeEntry> {
  const result = git.run(root, args);
  const found = new Map<string, TreeEntry>();
  if (result.status !== 0) return found;
  for (const entry of splitZ(result.stdout)) {
    const tab = entry.indexOf('\t');
    const [mode, type, id] = entry.slice(0, tab).split(' ');
    if (tab > 0 && mode !== undefined && type !== undefined && id !== undefined) found.set(entry.slice(tab + 1), { mode, type, id });
  }
  return found;
}

export function treeAt(git: Git, root: string, commit: string, paths: string[]): Map<string, TreeEntry> {
  return treeEntries(git, root, ['ls-tree', '-r', '-z', commit, '--', ...paths]);
}

export function blobAt(git: Git, root: string, commit: string, path: string): Buffer | null {
  const entry = treeEntries(git, root, ['--literal-pathspecs', 'ls-tree', '-z', commit, '--', path]).get(path);
  return entry === undefined ? null : blobById(git, root, entry.id);
}

export function blobById(git: Git, root: string, id: string): Buffer | null {
  const result = git.run(root, ['cat-file', 'blob', id]);
  return result.status === 0 ? result.stdout : null;
}

const HEADER = /^[0-9a-f]{40}(?:[0-9a-f]{24})? (\S+) (\d+)$/;

// One cat-file reads every path, where two processes for each path cost a few milliseconds a file. cat-file reads one name a line and drops a carriage return before the line break, so a path with either is read alone.
export function blobsAt(git: Git, root: string, commit: string, paths: string[]): Map<string, Buffer | null> {
  const named = paths.map((path) => ({ path, bytes: bytesOfName(path) }));
  const isAlone = (bytes: Buffer) => bytes.includes(0x0a) || bytes.includes(0x0d);
  const out = new Map<string, Buffer | null>();
  for (const { path, bytes } of named) if (isAlone(bytes)) out.set(path, blobAt(git, root, commit, path));
  const batch = named.filter(({ bytes }) => !isAlone(bytes));
  if (batch.length === 0) return out;
  const lines = Buffer.concat(batch.flatMap(({ bytes }) => [Buffer.from(`${commit}:./`), bytes, Buffer.from('\n')]));
  const result = git.run(root, ['cat-file', '--batch'], {}, lines);
  const replies = new BatchReplies(result.status === 0 ? result.stdout : Buffer.alloc(0));
  for (const { path } of batch) {
    const blob = replies.next();
    out.set(path, blob === undefined ? blobAt(git, root, commit, path) : blob);
  }
  return out;
}

// Takes objects by their id, which has no name to quote. An object the clone does not hold has no size and no text.
export function sizesOf(git: Git, root: string, ids: string[]): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const line of batchOf(git, root, '--batch-check', ids).toString('latin1').split('\n')) {
    const header = HEADER.exec(line);
    if (header !== null && header[1] === 'blob') sizes.set(line.slice(0, line.indexOf(' ')), Number(header[2]));
  }
  return sizes;
}

export function blobsById(git: Git, root: string, ids: string[]): Map<string, Buffer | null> {
  const replies = new BatchReplies(batchOf(git, root, '--batch', ids));
  return new Map(ids.map((id) => [id, replies.next() ?? null]));
}

function batchOf(git: Git, root: string, how: string, ids: string[]): Buffer {
  if (ids.length === 0) return Buffer.alloc(0);
  const result = git.run(root, ['cat-file', how], {}, Buffer.from(ids.map((id) => `${id}\n`).join('')));
  return result.status === 0 ? result.stdout : Buffer.alloc(0);
}

class BatchReplies {
  private at = 0;

  constructor(private readonly printed: Buffer) {}

  next(): Buffer | null | undefined {
    const end = this.printed.indexOf(0x0a, this.at);
    if (end < 0) return undefined;
    const header = HEADER.exec(this.printed.subarray(this.at, end).toString('latin1'));
    this.at = end + 1;
    if (header === null) return null;
    const start = this.at;
    const size = Number(header[2]);
    this.at += size + 1;
    return header[1] === 'blob' ? this.printed.subarray(start, start + size) : null;
  }
}
