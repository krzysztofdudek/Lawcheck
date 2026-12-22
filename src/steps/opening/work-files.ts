import type { Law } from '../../core/law/law.js';
import { ruleKinds } from '../../core/law/rule-files.js';
import type { Kinds } from '../../core/law/rule-files.js';
import { typeFiles } from '../../core/law/typing.js';
import type { Read, TypedFile } from '../../core/law/typing.js';
import { Stop, readError } from '../../core/report/errors.js';
import { LAW, WRITTEN } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { onDisk } from '../../core/text/names.js';
import type { RunTools } from './run-tools.js';

type Doors = Pick<RunTools, 'git' | 'disk'>;

export interface WorkFiles {
  listed: Set<string>;
  files: string[];
  read: Read;
}

export interface RuleFiles extends WorkFiles {
  kinds: Kinds;
}

export function workFiles({ git, disk }: Doors, root: string): WorkFiles {
  const listed = git.listedPaths(root);
  return { listed, files: git.listFiles(root, listed), read: disk.onceReader(root) };
}

export function ruleFileErrors(tools: Doors, root: string, law: Law): RuleFiles & { errors: ErrorItem[] } {
  const work = workFiles(tools, root);
  const kinds = ruleKinds(law, work.files, work.read, (path) => tools.disk.isLink(root, path));
  return { ...work, kinds, errors: kinds.errors.length > 0 ? kinds.errors : kinds.unreadable };
}

export function loadRuleFiles(tools: Doors, root: string, law: Law, withContext = true): RuleFiles {
  const loaded = ruleFileErrors(tools, root, law);
  if (loaded.kinds.errors.length > 0) throw new Stop(loaded.kinds.errors);
  if (withContext && loaded.kinds.unreadable.length > 0) throw new Stop(loaded.kinds.unreadable);
  return loaded;
}

// git lists nothing beyond a symbolic link, so a .lawcheck that is one says nothing of what git ignores.
export function isLawIgnored(disk: Doors['disk'], root: string, files: string[]): boolean {
  return !files.includes(LAW) && !disk.isLink(root, '.lawcheck');
}

export interface ToType {
  root: string;
  law: Law;
  files: string[];
  read: Read;
  unreadable?: ErrorItem[];
}

export interface TypedFiles {
  typed: TypedFile[];
  untyped: string[];
}

export function typingErrors({ disk, record }: Pick<RunTools, 'disk' | 'record'>, toType: ToType): TypedFiles & { errors: ErrorItem[] } {
  const { root, law, files, read, unreadable = [] } = toType;
  const typing = typeFiles(
    files.filter((path) => !WRITTEN.has(path)),
    law,
    { read, binaryAt: (path) => disk.startsBinary(onDisk(root, path)), step: (path) => record.step(`typing ${path}`) },
  );
  const { typed, untyped, overlaps } = typing;
  const cannotRead = [...typing.unreadable];
  for (const item of unreadable) if (!cannotRead.some((known) => known.file === item.file)) cannotRead.push(item);
  return { typed, untyped, errors: cannotRead.length > 0 ? cannotRead : overlaps };
}

export function typeAll(tools: Pick<RunTools, 'disk' | 'record'>, toType: ToType): TypedFiles {
  const { typed, untyped, errors } = typingErrors(tools, toType);
  if (errors.length > 0) throw new Stop(errors);
  return { typed, untyped };
}

// Reads one file, its text or whether it is binary, and ends the run when it cannot be read.
export function bytesOf<T>(read: (path: string) => T, path: string): T {
  try {
    return read(path);
  } catch (error) {
    throw new Stop([readError(path, error)]);
  }
}
