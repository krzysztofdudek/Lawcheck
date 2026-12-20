import { join } from 'node:path';
import { fileNow } from '../../adapters/disk/read-file.js';
import { blobAt, blobById, blobsAt, treeAt } from '../../adapters/git/blobs.js';
import type { Git } from '../../adapters/git/git.js';
import { mergeBase, resolveCommit } from '../../adapters/git/questions.js';
import type { StepRecord } from '../../adapters/machine/step-record.js';
import { lawDifference } from '../../core/law/difference.js';
import type { Law } from '../../core/law/law.js';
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

function lawIfValid(record: StepRecord, bytes: Buffer | null): Law | null {
  if (bytes === null) return null;
  record.step('reading the law');
  return parseLaw(bytes.toString('utf8')).law;
}

function ofLaw(record: StepRecord, versions: Versions): string[] {
  const before = lawIfValid(record, versions.before);
  const after = lawIfValid(record, versions.after);
  const changed = ofFile(LAW, versions);
  if (changed.length === 0 || before === null || after === null) return changed;
  const told = lawDifference(before, after);
  return told.length > 0 ? told : [`edits ${LAW} without changing a rule or a type`];
}

function forkOf(git: Git, root: string, base: string): string | null {
  const commit = resolveCommit(git, root, base);
  return commit === null ? null : mergeBase(git, root, commit);
}

export interface ChangedFrom {
  root: string;
  base: string;
  files: string[];
  changed: Set<string>;
}

// What the change does to the law that judges it, read against the merge base of HEAD and the base. A file that cannot be told apart in words is named, so the list is never empty when the law changed.
export function lawChanges({ git, record }: RunTools, { root, base, files, changed }: ChangedFrom): string[] {
  const fork = forkOf(git, root, base);
  if (fork === null) return [];
  const now = (path: string) => fileNow(join(root, path));
  const items = ofLaw(record, { before: blobAt(git, root, fork, LAW), after: now(LAW) });
  const here = new Set(files);
  const before = treeAt(git, root, fork, [RULES_DIR.slice(0, -1)]);
  const names = new Set([...before.keys()].filter((path) => !here.has(path)));
  for (const path of changed) if (path.startsWith(RULES_DIR)) names.add(path);
  for (const path of [...names].sort()) {
    const entry = before.get(path);
    items.push(...ofFile(path, { before: entry === undefined ? null : blobById(git, root, entry.id), after: now(path) }));
  }
  return [...items, ...ofFile(CONFIG, { before: blobAt(git, root, fork, CONFIG), after: now(CONFIG) })];
}

export function atBase(git: Git, root: string, base: string): ((paths: string[]) => Map<string, Buffer | null>) | null {
  const fork = forkOf(git, root, base);
  return fork === null ? null : (paths) => blobsAt(git, root, fork, paths);
}
