import { join } from 'node:path';
import type { GitDoor } from '../../core/doors/git.js';
import type { StepRecordDoor } from '../../core/doors/machine.js';
import { lawDifference } from '../../core/law/difference.js';
import type { Law } from '../../core/law/law.js';
import { looserMoves } from '../../core/law/looser.js';
import type { Looser } from '../../core/law/looser.js';
import { typeFiles } from '../../core/law/typing.js';
import type { Read } from '../../core/law/typing.js';
import { parseLaw } from '../../core/law/parse-law.js';
import { CONFIG, LAW, RULES_DIR } from '../../core/report/paths.js';
import { named } from '../../core/text/escapes.js';
import type { RunTools } from './run-tools.js';

interface Versions {
  before: Buffer | null;
  after: Buffer | null;
}

function ofFile(path: string, { before, after }: Versions): string[] {
  if (before === null && after === null) return [];
  const shown = named(path);
  if (before === null) return [`adds ${shown}`];
  if (after === null) return [`removes ${shown}`];
  return before.equals(after) ? [] : [`changes ${shown}`];
}

function lawIfValid(record: StepRecordDoor, bytes: Buffer | null): Law | null {
  if (bytes === null) return null;
  record.step('reading the law');
  return parseLaw(bytes.toString('utf8')).law;
}

function ofLaw(record: StepRecordDoor, versions: Versions): string[] {
  const before = lawIfValid(record, versions.before);
  const after = lawIfValid(record, versions.after);
  const changed = ofFile(LAW, versions);
  if (changed.length === 0 || before === null || after === null) return changed;
  const told = lawDifference(before, after);
  return told.length > 0 ? told : [`edits ${LAW} without changing a rule or a type`];
}

function forkOf(git: GitDoor, root: string, base: string): string | null {
  const commit = git.resolveCommit(root, base);
  return commit === null ? null : git.mergeBase(root, commit);
}

export interface ChangedFrom {
  root: string;
  base: string;
  files: string[];
  changed: Set<string>;
}

// What the change does to the law that judges it, read against the merge base of HEAD and the base. A file that cannot be told apart in words is named, so the list is never empty when the law changed.
export function lawChanges({ git, disk, record }: RunTools, { root, base, files, changed }: ChangedFrom): string[] {
  const fork = forkOf(git, root, base);
  if (fork === null) return [];
  const now = (path: string) => disk.fileNow(join(root, path));
  const items = ofLaw(record, { before: git.blobAt(root, fork, LAW), after: now(LAW) });
  const here = new Set(files);
  const before = git.treeAt(root, fork, [RULES_DIR.slice(0, -1)]);
  const names = new Set([...before.keys()].filter((path) => !here.has(path)));
  for (const path of changed) if (path.startsWith(RULES_DIR)) names.add(path);
  for (const path of [...names].sort()) {
    const entry = before.get(path);
    items.push(...ofFile(path, { before: entry === undefined ? null : git.blobById(root, entry.id), after: now(path) }));
  }
  return [...items, ...ofFile(CONFIG, { before: git.blobAt(root, fork, CONFIG), after: now(CONFIG) })];
}

export interface Retyped {
  root: string;
  fork: string;
  files: string[];
  read: Read;
  // Whether the run reports a file of the required folders that has no type.
  reports: (path: string) => boolean;
}

// Null when there is nothing to compare: the base held no law, or the law of the change does not parse, which ends the run elsewhere.
export function looserThanBase({ git, disk, record }: RunTools, { root, fork, files, read, reports }: Retyped): Looser[] | 'unreadable' | null {
  const bytes = git.blobAt(root, fork, LAW);
  const now = disk.fileNow(join(root, LAW));
  if (bytes === null || now === null || bytes.equals(now)) return null;
  const before = lawIfValid(record, bytes);
  if (before === null) return 'unreadable';
  const after = lawIfValid(record, now);
  if (after === null) return null;
  const typing = (law: Law) => typeFiles(files, law, { read, binaryAt: read.startsBinary, step: (path) => record.step(`typing ${path}`) });
  const then = typing(before);
  const today = typing(after);
  // A file that two types of the new law match, or whose text cannot be read, ends the run with an error of its own.
  const failed = new Set([...today.overlaps, ...today.unreadable].map(({ file }) => file));
  const told = (path: string) => failed.has(path) || after.ignored.matches(path) || (after.required.matches(path) && reports(path));
  return looserMoves({ before: { law: before, typed: then.typed }, after: { law: after, typed: today.typed }, told });
}

export function atBase(git: GitDoor, root: string, base: string): ((paths: string[]) => Map<string, Buffer | null>) | null {
  const fork = forkOf(git, root, base);
  return fork === null ? null : (paths) => git.blobsAt(root, fork, paths);
}
