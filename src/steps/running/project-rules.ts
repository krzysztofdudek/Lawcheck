import { join } from 'node:path';
import type { StepRecordDoor } from '../../core/doors/machine.js';
import type { ProjectAnswer, ProjectList, ProjectRun, RuleTask, ServeProject } from '../../core/doors/rules.js';
import type { ProjectFound } from '../../core/judgement/judge.js';
import type { Law, TypeDef } from '../../core/law/law.js';
import type { TypedFile } from '../../core/law/typing.js';
import type { FindingBudget } from '../../core/rule-answers/budget.js';
import { findingAsGiven, outcomeError, slowMessage } from '../../core/rule-answers/outcome-error.js';
import { NO_FILE } from '../../core/rule-answers/shapes.js';
import type { RawFinding } from '../../core/rule-answers/shapes.js';
import { lineProblem } from '../../core/rule-answers/validate.js';
import { decode, isBinary, splitLines } from '../../core/text/lines.js';
import { present } from '../../core/text/present.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import { bytesOf } from '../opening/work-files.js';
import { STEP } from './portion/faults.js';
import { ruleFileOf } from './portion/script-rules.js';
import type { RulesRun } from './portion/script-rules.js';
import type { RuleView } from './portion/script-view.js';

export interface ProjectAsked {
  run: RulesRun;
  record: StepRecordDoor;
  law: Law;
  typed: TypedFile[];
  // Rules of the law, or the one that is tried.
  rules: string[];
  budget: FindingBudget;
}

function listOf({ files }: RuleView, typeOf: Map<string, TypeDef>): ProjectList {
  const places = new Map<string, number>();
  const typeAt = new Int32Array(files.length);
  files.forEach((path, at) => {
    const id = typeOf.get(path)?.id;
    if (id !== undefined && !places.has(id)) places.set(id, places.size);
    typeAt[at] = id === undefined ? -1 : present(places.get(id));
  });
  return { paths: files, ids: [...places.keys()], typeAt };
}

interface FileAsked {
  path: string;
  what: Parameters<ServeProject>[0];
  asker: string;
}

async function answerAbout({ read, reader }: RuleView, { path, what, asker }: FileAsked): Promise<ProjectAnswer> {
  const bytes = bytesOf(read, path);
  const binary = isBinary(bytes);
  if (what === 'read') return binary ? { text: null, absent: 'binary' } : { text: decode(bytes), absent: null };
  if (binary) return what === 'tree' ? { language: null, tree: null, absent: 'no-reader' } : { uses: null, absent: 'no-reader' };
  const file = { path, text: decode(bytes) };
  return reader.serve([file], asker)(what, file);
}

// Whatever a rule asks for at once, and however many rules ask, one file is read, answered and let go before the next. So the run holds one text or one tree of the whole project at a time, and what a rule keeps of them is in its own process.
function serving(view: RuleView, record: StepRecordDoor): (rule: string) => ServeProject {
  let last: Promise<unknown> = Promise.resolve();
  return (rule) => {
    const asker = `the script rule ${rule}`;
    return (what, at, deliver) => {
      const done = last.then(async () => {
        const path = present(view.files[at]);
        record.step(`reading ${path} for ${asker}`, path);
        try {
          await deliver(await answerAbout(view, { path, what, asker }));
        } finally {
          view.reader.letGo();
        }
      });
      // A failed read fails the rule that asked, through done, and the next turn still runs.
      last = done.catch(() => undefined);
      return done;
    };
  };
}

interface Lined {
  lineCount: number;
  waivers: Waiver[];
}

// The files that findings name, each read once: whether it has the lines, and its waivers, which cover such a finding outside the change too.
function linesNamed({ run: { view }, law, record }: ProjectAsked, typeOf: Map<string, TypeDef>, raw: RawFinding[]): Map<string, Lined> {
  const known = waivable(law);
  const named = new Set(raw.filter(({ line }) => line !== undefined).map(({ file }) => file));
  return new Map([...named].map((path) => {
    record.step(`reading ${path}`, path);
    const bytes = bytesOf(view.read, path);
    const lines = isBinary(bytes) ? [] : splitLines(decode(bytes));
    const type = typeOf.get(path);
    const waivers = type === undefined ? [] : waiversIn({ type, lines }, known).waivers;
    // A string cut from the text would keep all of it.
    return [path, { lineCount: lines.length, waivers: structuredClone(waivers) }];
  }));
}

function projectTask({ run, budget }: ProjectAsked, rule: string, project: ProjectRun): RuleTask {
  const { view: { root, filesOf }, modules, signal } = run;
  return {
    run: { root, rule, ruleFile: join(modules, ruleFileOf(rule)), files: [], project, filesOf, budget, signal },
    notStarted: () => (signal.aborted ? { slow: slowMessage('not started') } : null),
  };
}

// The one run of each rule about the whole project. It comes before the first portion, since it lets go of what the reader holds after each file.
export async function runProjectRules(asked: ProjectAsked): Promise<ProjectFound> {
  const { run, record, typed, rules, budget } = asked;
  const { view, faults, copy } = run;
  if (rules.length === 0) return { raw: [], waiversOf: new Map(), typeOf: new Map() };
  const typeOf = new Map(typed.map(({ path, type }) => [path, type]));
  const list = listOf(view, typeOf);
  const serve = serving(view, record);
  const isListed = (path: string) => view.listed.has(path);
  const ran = await run.runners.judge(rules.map((rule) => projectTask(asked, rule, { list, isListed, serve: serve(rule) })));
  const raw: RawFinding[] = [];
  for (const [at, rule] of rules.entries()) {
    const outcome = present(ran[at]);
    if ('findings' in outcome) for (const finding of outcome.findings) raw.push(findingAsGiven(finding, copy));
    else faults.ofRule(STEP.rules, rule, outcomeError(ruleFileOf(rule), outcome, copy));
  }
  if (budget.passed()) faults.stopAfter(STEP.rules);
  const lined = linesNamed(asked, typeOf, raw);
  for (const { rule, file, line } of raw) {
    const problem = line === undefined ? null : lineProblem(line, present(lined.get(file)).lineCount);
    if (problem !== null) faults.ofRule(STEP.rules, rule, outcomeError(ruleFileOf(rule), { crash: `returns ${problem} for ${file}` }, copy));
  }
  const named = new Set(raw.map(({ file }) => file).filter((file) => file !== NO_FILE));
  return {
    raw,
    waiversOf: new Map([...lined].map(([path, { waivers }]) => [path, waivers])),
    typeOf: new Map([...named].map((path) => [path, typeOf.get(path)?.id ?? ''])),
  };
}
