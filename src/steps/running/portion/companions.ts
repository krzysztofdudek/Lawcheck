import { join } from 'node:path';
import type { RuleTask } from '../../../core/doors/rules.js';
import type { ReviewerRule } from '../../../core/law/rule-files.js';
import { errorItem, readError } from '../../../core/report/errors.js';
import type { ErrorItem } from '../../../core/report/shapes.js';
import { outcomeError, slowMessage } from '../../../core/rule-answers/outcome-error.js';
import type { RuleFile, RuleOutcome } from '../../../core/rule-answers/shapes.js';
import { decode, isBinary } from '../../../core/text/lines.js';
import { boundTo } from './script-rules.js';
import type { BoundRule, RulesRun } from './script-rules.js';
import { STEP } from './faults.js';
import { present } from '../../../core/text/present.js';

export interface ContextFile {
  path: string;
  text: string;
}

export type Companions = Map<string, Map<string, ContextFile[]>>;

export interface CompanionRun extends Omit<RulesRun, 'modules'> {
  reviewers: Map<string, ReviewerRule>;
  modules?: string;
}

export function pairedWith<F extends { path: string; rules: string[] }>(reviewers: Map<string, ReviewerRule>, files: F[]): BoundRule<F>[] {
  return boundTo([...reviewers].filter(([, { companion }]) => companion !== null).map(([rule]) => rule), files);
}

class FileRefused extends Error {
  constructor(readonly item: ErrorItem) {
    super(item.message);
  }
}

// The prompt already holds the judged file and the rule's context, so a path the module returns again adds nothing to it.
function filesFor({ view, copy }: CompanionRun, { context, companion }: ReviewerRule, file: RuleFile, paths: string[]): ContextFile[] {
  const refuse = (path: string, why: string) => {
    const message = `returns '${path}' for ${file.path}, which ${why}`;
    return new FileRefused(errorItem('rule-crashed', message, { file: copy?.nameOf?.(present(companion).path) ?? present(companion).path }));
  };
  const held = new Set([file.path, ...context.map(({ path }) => path)]);
  return [...new Set(paths)].filter((path) => !held.has(path)).map((path) => {
    if (!view.listed.has(path)) throw refuse(path, 'is no file git lists here');
    let bytes: Uint8Array;
    try {
      bytes = view.read(path);
    } catch (error) {
      throw new FileRefused(readError(path, error));
    }
    if (isBinary(bytes)) throw refuse(path, 'is binary');
    return { path, text: decode(bytes) };
  });
}

function answered(run: CompanionRun, { rule, files }: BoundRule, outcome: RuleOutcome): Map<string, ContextFile[]> {
  const reviewer = present(run.reviewers.get(rule));
  if (!('findings' in outcome)) throw new FileRefused(outcomeError(present(reviewer.companion).path, outcome, run.copy));
  return new Map(files.map((file) => [file.path, filesFor(run, reviewer, file, outcome.paths?.get(file.path) ?? [])]));
}

function taskFor({ view, reviewers, modules = view.root, signal }: CompanionRun, { rule, files }: BoundRule): RuleTask {
  const { root, filesOf } = view;
  const ruleFile = join(modules, present(present(reviewers.get(rule)).companion).path);
  const serve = view.reader.serve(files, `the companion of the reviewer rule ${rule}`);
  return {
    run: { root, rule, ruleFile, files, filesOf, signal, serve, entry: 'companion' },
    notStarted: () => (signal.aborted ? { slow: slowMessage('not started') } : null),
  };
}

// The module of each rule runs over the files the rule judges in a portion, as a script rule does, and gives each file the files that go into its prompt after the rule's context.
export async function resolveCompanions(run: CompanionRun, bound: BoundRule[]): Promise<Companions> {
  const { faults, runners } = run;
  const left = bound.filter(({ rule }) => !faults.hasFailed(STEP.companions, rule));
  const companions: Companions = new Map();
  if (left.length === 0) return companions;
  const ran = await runners.judge(left.map((one) => taskFor(run, one)));
  for (const [at, one] of left.entries()) {
    try {
      companions.set(one.rule, answered(run, one, present(ran[at])));
    } catch (error) {
      if (!(error instanceof FileRefused)) throw error;
      faults.ofRule(STEP.companions, one.rule, error.item);
    }
  }
  return companions;
}

export function contextOf(reviewer: ReviewerRule, companions: Companions, rule: string, path: string): ContextFile[] {
  return [...reviewer.context, ...(companions.get(rule)?.get(path) ?? [])];
}
