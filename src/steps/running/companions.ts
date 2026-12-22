import { join } from 'node:path';
import type { RuleTask } from '../../core/doors/rules.js';
import type { ReviewerRule } from '../../core/law/rule-files.js';
import type { TypedFile } from '../../core/law/typing.js';
import { errorItem, readError, Stop } from '../../core/report/errors.js';
import type { ErrorItem } from '../../core/report/shapes.js';
import { outcomeError, slowMessage } from '../../core/rule-answers/outcome-error.js';
import type { CopyOfRules } from '../../core/rule-answers/outcome-error.js';
import type { RuleFile, RuleOutcome } from '../../core/rule-answers/shapes.js';
import { decode, isBinary } from '../../core/text/lines.js';
import type { RunningTools } from './running-tools.js';
import { withinRulesTime } from './script-guard.js';
import { boundTo } from './script-rules.js';
import type { BoundRule } from './script-rules.js';
import type { RuleView } from './script-view.js';
import { present } from '../../core/text/present.js';

export interface ContextFile {
  path: string;
  text: string;
}

export type Companions = Map<string, Map<string, ContextFile[]>>;

export interface CompanionRun {
  view: RuleView;
  reviewers: Map<string, ReviewerRule>;
  modules?: string;
  copy?: CopyOfRules;
  // The time the script rules of the run share; without it the companions have their own.
  signal?: AbortSignal;
}

export function pairedWith(reviewers: Map<string, ReviewerRule>, files: TypedFile[]): BoundRule<TypedFile>[] {
  return boundTo([...reviewers].filter(([, { companion }]) => companion !== null).map(([rule]) => rule), files);
}

class FileRefused extends Error {
  constructor(readonly item: ErrorItem) {
    super(item.message);
  }
}

// The prompt already holds the judged file and the rule's context, so a path the module returns again adds nothing to it.
function filesFor({ view }: CompanionRun, { context, companion }: ReviewerRule, file: RuleFile, paths: string[]): ContextFile[] {
  const refuse = (path: string, why: string) => {
    const message = `returns '${path}' for ${file.path}, which ${why}`;
    return new FileRefused(errorItem('rule-crashed', message, { file: present(companion).path }));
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

function taskFor({ view, reviewers, modules = view.root }: CompanionRun, { rule, files }: BoundRule, signal: AbortSignal): RuleTask {
  const { root, filesOf } = view;
  const ruleFile = join(modules, present(present(reviewers.get(rule)).companion).path);
  const serve = view.serve(files, `the companion of the reviewer rule ${rule}`);
  return {
    run: { root, rule, ruleFile, files, filesOf, signal, serve, entry: 'companion' },
    notStarted: () => (signal.aborted ? { slow: slowMessage('not started') } : null),
  };
}

// The caller first makes sure the runner can keep its limits (guardRunner). The module of each rule runs once over the files the rule judges, in a runner of its own as a script rule does, and gives each file the files that go into its prompt after the rule's context.
export async function resolveCompanions({ rules }: RunningTools, run: CompanionRun, bound: BoundRule[]): Promise<Companions> {
  if (bound.length === 0) return new Map();
  const within = (signal: AbortSignal) => rules.runRules(bound.map((one) => taskFor(run, one, signal)));
  const ran = await (run.signal === undefined ? withinRulesTime(rules, within) : within(run.signal));
  const companions: Companions = new Map();
  const errors: ErrorItem[] = [];
  for (const [at, one] of bound.entries()) {
    try {
      companions.set(one.rule, answered(run, one, present(ran[at])));
    } catch (error) {
      if (!(error instanceof FileRefused)) throw error;
      errors.push(error.item);
    }
  }
  if (errors.length > 0) throw new Stop(errors);
  return companions;
}

export function contextOf(reviewer: ReviewerRule, companions: Companions, rule: string, path: string): ContextFile[] {
  return [...reviewer.context, ...(companions.get(rule)?.get(path) ?? [])];
}
