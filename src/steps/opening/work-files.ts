import { onceReader } from '../../adapters/disk/once-reader.js';
import { isLink } from '../../adapters/disk/places.js';
import { startsBinary } from '../../adapters/disk/read-file.js';
import type { Git } from '../../adapters/git/git.js';
import { listedPaths, listFiles } from '../../adapters/git/questions.js';
import type { StepRecord } from '../../adapters/machine/step-record.js';
import type { Law } from '../../core/law/law.js';
import { ruleKinds } from '../../core/law/rule-files.js';
import type { Kinds } from '../../core/law/rule-files.js';
import { typeFiles } from '../../core/law/typing.js';
import type { Read, TypedFile } from '../../core/law/typing.js';
import { Stop, readError } from '../../core/report/errors.js';
import { LAW, WRITTEN } from '../../core/report/paths.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { onDisk } from '../../core/text/names.js';

export interface WorkFiles {
  listed: Set<string>;
  files: string[];
  read: Read;
}

export interface RuleFiles extends WorkFiles {
  kinds: Kinds;
}

export function workFiles(git: Git, root: string): WorkFiles {
  const listed = listedPaths(git, root);
  return { listed, files: listFiles(root, listed), read: onceReader(root) };
}

export function ruleFileErrors(git: Git, root: string, law: Law): RuleFiles & { errors: ErrorItem[] } {
  const work = workFiles(git, root);
  const kinds = ruleKinds(law, work.files, work.read, (path) => isLink(root, path));
  return { ...work, kinds, errors: kinds.errors.length > 0 ? kinds.errors : kinds.unreadable };
}

export function loadRuleFiles(git: Git, root: string, law: Law, withContext = true): RuleFiles {
  const loaded = ruleFileErrors(git, root, law);
  if (loaded.kinds.errors.length > 0) throw new Stop(loaded.kinds.errors);
  if (withContext && loaded.kinds.unreadable.length > 0) throw new Stop(loaded.kinds.unreadable);
  return loaded;
}

// git lists nothing beyond a symbolic link, so a .lawcheck that is one says nothing of what git ignores.
export function isLawIgnored(root: string, files: string[]): boolean {
  return !files.includes(LAW) && !isLink(root, '.lawcheck');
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

export function typingErrors(record: StepRecord, toType: ToType): TypedFiles & { errors: ErrorItem[] } {
  const { root, law, files, read, unreadable = [] } = toType;
  const typing = typeFiles(
    files.filter((path) => !WRITTEN.has(path)),
    law,
    { read, binaryAt: (path) => startsBinary(onDisk(root, path)), step: (path) => record.step(`typing ${path}`) },
  );
  const { typed, untyped, overlaps } = typing;
  const cannotRead = [...typing.unreadable];
  for (const item of unreadable) if (!cannotRead.some((known) => known.file === item.file)) cannotRead.push(item);
  return { typed, untyped, errors: cannotRead.length > 0 ? cannotRead : overlaps };
}

export function typeAll(record: StepRecord, toType: ToType): TypedFiles {
  const { typed, untyped, errors } = typingErrors(record, toType);
  if (errors.length > 0) throw new Stop(errors);
  return { typed, untyped };
}

export function bytesOf(read: Read, path: string): Uint8Array {
  try {
    return read(path);
  } catch (error) {
    throw new Stop([readError(path, error)]);
  }
}
