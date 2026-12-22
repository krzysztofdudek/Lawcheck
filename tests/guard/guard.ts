import { changes, git, resolve, Tree } from './git.ts';
import { addedMarkers, platformChecks, platformReasons, removedTests, sources } from './test-checks.ts';
import { pathChecks, promiseChecks, scriptChecks } from './change-checks.ts';
import { budgetChecks, numberChecks, numberFiles } from './number-checks.ts';
import { ratchetChecks, sabotageChecks } from './list-checks.ts';
import { addedRecords, settle } from './records.ts';
import { snapshot } from './snapshot.ts';
import type { Config, Judging, Report, Sources, Weakening } from './types.ts';

export { leadingRows } from './snapshot.ts';
export { approvalHash, parseAnchor, whatMatches } from './records.ts';
export { render } from './render.ts';
export { loadConfig, RECORD_KINDS } from './types.ts';
export type { Config, Direction, Finding, NeverKind, RecordKind, Report, Weakening } from './types.ts';

// The commits a judgment compares: the merge base of the base and the head, and the head; the base's own guard is the one that judges.
function revisions(repo: string, revs: { base: string; head: string }): { base: string; mergeBase: string; head: string } {
  const base = resolve(repo, revs.base);
  const head = resolve(repo, revs.head);
  if (!base) throw new Error(`the base '${revs.base}' is not a commit in ${repo}`);
  if (!head) throw new Error(`the head '${revs.head}' is not a commit in ${repo}`);
  const mergeBase = git(repo, ['merge-base', base, head]).trim();
  if (!mergeBase) throw new Error(`'${revs.base}' and '${revs.head}' have no merge base`);
  return { base, mergeBase, head };
}

function judging(repo: string, commits: { base: string; mergeBase: string; head: string }, config: Config, add: (w: Weakening) => void): Judging {
  const before = new Tree(repo, commits.mergeBase);
  const after = new Tree(repo, commits.head);
  const diff = changes(repo, commits.mergeBase, commits.head);
  const beforeSources = sources(before, config);
  const afterSources = sources(after, config);
  const renamedFrom = new Map(diff.filter((c) => c.status === 'R').map((c) => [c.path, c.from]));
  return { config, before, after, judgeTree: new Tree(repo, commits.base), diff, renamedFrom, beforeSources, afterSources, add };
}

const names = (all: Sources): string[] => [...all.values()].flatMap((s) => s.tests.map((t) => t.id));

export function judge(repo: string, revs: { base: string; head: string }, config: Config, today = new Date().toISOString().slice(0, 10)): Report {
  const commits = revisions(repo, revs);
  const weakenings: Weakening[] = [];
  const ctx = judging(repo, commits, config, (w) => { weakenings.push(w); });
  removedTests(ctx);
  const reasons = platformReasons(ctx.judgeTree, config);
  addedMarkers(ctx, reasons);
  pathChecks(ctx);
  const scripts = scriptChecks(ctx);
  const snaps = { before: snapshot(ctx.before, config, names(ctx.beforeSources)), after: snapshot(ctx.after, config, names(ctx.afterSources)) };
  promiseChecks(ctx, snaps);
  const tables = numberChecks(ctx);
  budgetChecks(ctx, tables);
  sabotageChecks(ctx, snaps);
  ratchetChecks(ctx);
  platformChecks(ctx);
  const added = addedRecords(ctx);
  const { findings, records } = settle(ctx, { base: commits.base, today, weakenings, added, snaps, tables, scripts });
  const notes: string[] = [];
  if (!reasons.found) notes.push(`the base has no ${config.platformReasons.export} in ${config.platformReasons.file}, so no new skip can pass`);
  // The first file of numbers is the one the guard always had; another is noted only once the base holds it.
  const [first] = numberFiles(config);
  for (const file of numberFiles(config)) if (ctx.after.read(file) === null && (file === first || ctx.before.read(file) !== null)) notes.push(`${file} does not exist on the head; no number was compared`);
  return { ...commits, findings, records, notes, passed: findings.every((f) => f.cleared) };
}
