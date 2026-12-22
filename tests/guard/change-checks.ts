import type { Tree } from './git.ts';
import { matchesAny } from './glob.ts';
import { fencedBlocks, tableRows } from './markdown.ts';
import { findRowFile, same, specFiles, type Snapshot } from './snapshot.ts';
import { count, type Judging } from './types.ts';

export function pathChecks({ config, diff, add }: Judging): void {
  for (const change of diff) {
    const paths = change.status === 'R' ? [change.from, change.path] : [change.path];
    const label = change.status === 'R' ? `${change.from} -> ${change.path}` : change.path;
    const verb = { A: 'added', M: 'changed', D: 'deleted', R: 'renamed', T: 'changed in type' }[change.status];
    if (paths.some((p) => matchesAny(p, config.paths.guard))) add({ kind: 'guard-changed', subject: change.path, where: label, detail: `${verb}: a file of the suite guard` });
    if (paths.some((p) => matchesAny(p, config.paths.ci))) add({ kind: 'ci-changed', subject: change.path, where: label, detail: `${verb}: a CI file` });
    if (paths.some((p) => matchesAny(p, config.paths.harness) && !matchesAny(p, config.paths.expected))) add({ kind: 'harness-changed', subject: change.path, where: label, detail: `${verb}: the harness, the reporter or the runner` });
    if (paths.some((p) => matchesAny(p, config.paths.law))) add({ kind: 'law-changed', subject: change.path, where: label, detail: `${verb}: the repository's own law` });
    if (change.status !== 'A' && matchesAny(change.from, config.paths.expected)) add({ kind: 'expected-changed', subject: change.from, where: label, detail: `${verb}: an expected file` });
  }
}

export type Scripts = { [k: string]: string } | null;

function scripts(tree: Tree): Scripts {
  try {
    return (JSON.parse(tree.read('package.json') ?? '{}') as { scripts?: { [k: string]: string } }).scripts ?? {};
  } catch {
    return null;
  }
}

// The scripts of package.json run in CI, so a changed one is a change of CI. Returns the head's scripts.
export function scriptChecks({ before, after, diff, add }: Judging): Scripts {
  const sBefore = scripts(before);
  const sAfter = scripts(after);
  if (sBefore === null || sAfter === null) {
    if (diff.some((c) => c.path === 'package.json')) add({ kind: 'ci-changed', subject: 'package.json#scripts', where: 'package.json', detail: 'package.json does not parse, so its scripts may have changed' });
    return sAfter;
  }
  for (const key of new Set([...Object.keys(sBefore), ...Object.keys(sAfter)])) {
    if (sBefore[key] === sAfter[key]) continue;
    const detail = sBefore[key] === undefined ? `script added: ${JSON.stringify(sAfter[key])}` : sAfter[key] === undefined ? `script removed: ${JSON.stringify(sBefore[key])}` : `script changed: ${JSON.stringify(sBefore[key])} -> ${JSON.stringify(sAfter[key])}`;
    add({ kind: 'ci-changed', subject: `package.json#scripts.${key}`, where: 'package.json', detail });
  }
  return sAfter;
}

function promiseRows({ config }: Judging, tree: Tree): Map<string, Array<{ text: string; line: number }>> {
  const out = new Map<string, Array<{ text: string; line: number }>>();
  for (const [file, header] of Object.entries(config.promiseTables ?? {})) {
    for (const row of tableRows(tree.read(file) ?? '', header)) out.set(`${file} ${row.key}`, [...(out.get(`${file} ${row.key}`) ?? []), { text: row.text, line: row.line }]);
  }
  return out;
}

// A row of a table of promises, read by its first cell: a changed or removed row is a changed promise, an added one is not.
function tableChecks(ctx: Judging): void {
  const rowsNow = promiseRows(ctx, ctx.after);
  for (const [key, olds] of promiseRows(ctx, ctx.before)) {
    const unmatched = [...(rowsNow.get(key) ?? [])].map((r) => r.text);
    const changed: Array<{ text: string; line: number }> = [];
    for (const old of olds) {
      const at = unmatched.indexOf(old.text);
      if (at === -1) changed.push(old);
      else unmatched.splice(at, 1);
    }
    const now = unmatched.sort().join('\n');
    for (const old of changed) {
      ctx.add({ kind: 'promise-changed', subject: key, where: `${key.split(' row ')[0]}:${old.line}`, detail: now ? `a row of a table of promises changed: ${old.text} -> ${now.replaceAll('\n', ' ; ')}` : `a row of a table of promises removed: ${old.text}`, state: `${old.text}\n=>\n${now || 'removed'}` });
    }
  }
}

function blockChanges({ before, after, add }: Judging, files: string[], kind: 'promise-changed' | 'docs-example-changed'): void {
  for (const file of files) {
    const old = fencedBlocks(before.read(file) ?? '');
    if (old.length === 0) continue;
    const kept = count(fencedBlocks(after.read(file) ?? ''), (b) => b.content);
    for (const block of old) {
      const left = kept.get(block.content) ?? 0;
      if (left > 0) { kept.set(block.content, left - 1); continue; }
      add({ kind, subject: `${file} ${block.key}`, where: `${file}:${block.line}`, detail: `an example block of ${kind === 'promise-changed' ? 'a page of promises' : 'a docs page'} changed or removed` });
    }
  }
}

export function promiseChecks(ctx: Judging, snaps: { before: Snapshot; after: Snapshot }): void {
  const { config, before, diff, add } = ctx;
  for (const [key, texts] of snaps.before.invariants) {
    if (same(texts, snaps.after.invariants.get(key))) continue;
    add({ kind: 'promise-changed', subject: key, where: findRowFile(before, config, key), detail: snaps.after.invariants.has(key) ? `promise reworded: ${texts[0]} -> ${snaps.after.invariants.get(key)![0]}` : `promise removed: ${texts[0]}`, promise: key });
  }
  tableChecks(ctx);
  const changedPaths = new Set(diff.filter((c) => c.status !== 'A').map((c) => c.from));
  blockChanges(ctx, specFiles(before, config).filter((f) => changedPaths.has(f)), 'promise-changed');
  const promiseFiles = new Set(specFiles(before, config));
  blockChanges(ctx, [...before.list()].filter((p) => matchesAny(p, config.docs) && changedPaths.has(p) && !promiseFiles.has(p)).sort(), 'docs-example-changed');
}
