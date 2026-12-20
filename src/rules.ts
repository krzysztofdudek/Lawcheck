import { join } from 'node:path';
import { trackedLinks } from './adapters/git/links.js';
import { workTreeTop } from './adapters/git/questions.js';
import { rulesDeadline } from './adapters/rule-host/clock.js';
import { linksOut, runnerProblem } from './adapters/rule-host/root.js';
import { RuleHost } from './adapters/rule-host/rule-host.js';
import type { RuleTask } from './adapters/rule-host/rule-host.js';
import type { RuleRun } from './adapters/rule-host/rule-run.js';
import type { ReviewerRule } from './core/law/rule-files.js';
import type { Read } from './core/law/typing.js';
import { Stop, readError } from './core/report/errors.js';
import type { ErrorItem } from './core/report/shapes.js';
import { outcomeError, slowMessage } from './core/rule-answers/outcome-error.js';
import type { CopyOfRules } from './core/rule-answers/outcome-error.js';
import type { RuleFile, RuleOutcome } from './core/rule-answers/shapes.js';
import { safeText } from './core/text/escapes.js';
import { decode, isBinary } from './core/text/lines.js';
import { hide } from './keys.js';
import type { Reads } from './adapters/readers/rule-asks.js';
import { git, lifetime, record } from './thread.js';

const host = new RuleHost({ record, lifetime, print: (lines) => process.stderr.write(safeText(hide(lines)) + '\n') });

export function runRule(run: RuleRun): Promise<RuleOutcome> {
  return host.runRule(run);
}

export function runRules(tasks: RuleTask[], limit?: number): Promise<RuleOutcome[]> {
  return host.runRules(tasks, limit);
}

export interface ContextFile {
  path: string;
  text: string;
}

export type Companions = Map<string, Map<string, ContextFile[]>>;

export interface CompanionRun {
  root: string;
  modules?: string;
  files: string[];
  read: Read;
  filesOf: Map<string, string[]>;
  serve: Reads;
  signal?: AbortSignal;
  copy?: CopyOfRules;
}

// The prompt already holds the judged file and the rule's context, so a path the module returns again adds nothing to it.
function filesFor(run: CompanionRun, reviewer: ReviewerRule, file: RuleFile, paths: string[], listed: Set<string>): ContextFile[] | ErrorItem {
  const module = reviewer.companion!.path;
  const crashed = (message: string): ErrorItem => ({ code: 'rule-crashed', file: module, line: null, message });
  const seen = new Set([file.path, ...reviewer.context.map((item) => item.path)]);
  const out: ContextFile[] = [];
  for (const path of paths) {
    if (seen.has(path)) continue;
    seen.add(path);
    const quoted = `'${path}'`;
    if (!listed.has(path)) return crashed(`returns ${quoted} for ${file.path}, which is no file git lists here`);
    let bytes: Uint8Array;
    try {
      bytes = run.read(path);
    } catch (error) {
      return readError(path, error);
    }
    if (isBinary(bytes)) return crashed(`returns ${quoted} for ${file.path}, which is binary`);
    out.push({ path, text: decode(bytes) });
  }
  return out;
}

// The caller first makes sure the runner can keep its limits (guardRunner). The module of each rule runs once over the files the rule judges, in a runner of its own as a script rule does, and gives each file the files that go into its prompt after the rule's context.
export async function resolveCompanions(run: CompanionRun, reviewers: Map<string, ReviewerRule>, bound: { rule: string; files: RuleFile[] }[]): Promise<Companions> {
  const wanted = bound.filter(({ rule, files }) => files.length > 0 && reviewers.get(rule)?.companion != null);
  if (wanted.length === 0) return new Map();
  const own = run.signal === undefined ? rulesDeadline() : null;
  const signal = run.signal ?? own!.signal;
  const ran = await runRules(
    wanted.map(({ rule, files }) => ({
      run: { root: run.root, rule, ruleFile: join(run.modules ?? run.root, reviewers.get(rule)!.companion!.path), files, filesOf: run.filesOf, signal, serve: run.serve(files, `the companion of the reviewer rule ${rule}`), entry: 'companion' as const },
      notStarted: () => (signal.aborted ? { slow: slowMessage('not started') } : null),
    })),
  );
  const outcomes = wanted.map(({ rule, files }, at) => ({ rule, files, outcome: ran[at]! }));
  own?.clear();
  const listed = new Set(run.files);
  const companions: Companions = new Map();
  const errors: ErrorItem[] = [];
  for (const { rule, files, outcome } of outcomes) {
    const reviewer = reviewers.get(rule)!;
    const module = reviewer.companion!.path;
    if (!('findings' in outcome)) {
      errors.push(outcomeError(module, outcome, run.copy));
      continue;
    }
    const byFile = new Map<string, ContextFile[]>();
    for (const file of files) {
      const found = filesFor(run, reviewer, file, outcome.paths?.get(file.path) ?? [], listed);
      if (!Array.isArray(found)) {
        errors.push(found);
        break;
      }
      byFile.set(file.path, found);
    }
    companions.set(rule, byFile);
  }
  if (errors.length > 0) throw new Stop(errors);
  return companions;
}

export function contextOf(reviewer: ReviewerRule, companions: Companions, rule: string, path: string): ContextFile[] {
  const added = companions.get(rule)?.get(path);
  return added === undefined || added.length === 0 ? reviewer.context : [...reviewer.context, ...added];
}

function linkError(link: { path: string; target: string }): ErrorItem {
  return { code: 'link-outside-root', file: link.path, line: null, message: `the link leads to ${link.target}, outside the git work tree and Lawcheck's folder, and a script rule could read through it` };
}

export function guardRunner(root: string): void {
  const unsupported = runnerProblem(root);
  if (unsupported !== null) throw new Stop([{ code: 'path-unsupported', file: null, line: null, message: unsupported }]);
  const out = linksOut(root, workTreeTop(git, root), trackedLinks(git, root));
  if (out.length > 0) throw new Stop(out.map(linkError));
}
