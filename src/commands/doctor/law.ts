import { languageOf, walk } from '../../core/law/law.js';
import type { Law } from '../../core/law/law.js';
import type { Kinds } from '../../core/law/rule-files.js';
import { thenAgain } from '../../core/report/next-steps.js';
import type { MachineDoor } from '../../core/doors/machine.js';
import { MEMORY_BYTES } from '../../core/report/limits.js';
import { CONFIG, LAW } from '../../core/report/paths.js';
import { runnerLine } from '../../core/settings/runners.js';
import { count, mib, MiB, plural } from '../../core/text/numbers.js';
import { configErrors, configText, overriddenBy, reviewerNameErrors, reviewersInForce } from '../../steps/opening/configured.js';
import { belowPart, lawsBelow, notInitialized, WRITE_BY_HAND } from '../../steps/opening/root.js';
import { isLawIgnored, ruleFileErrors, typingErrors } from '../../steps/opening/work-files.js';
import { lawErrors } from '../../steps/opening/work-law.js';
import { doctorStep, fail, failOf, note, ok, stepTo } from './rows.js';
import type { Found, Inputs, Row } from './rows.js';
import { present } from '../../core/text/present.js';

function rowOfNoLaw({ cwd, tools: { git } }: Inputs): Row {
  const left = notInitialized(git, cwd);
  if (left.command !== undefined) return fail(left.message, doctorStep(left));
  const none = 'no .lawcheck/law.yaml in this directory or any above it';
  const below = lawsBelow(git, cwd);
  if (below.length === 0) return fail(none, stepTo('lawcheck init  (only when the user wants a law here)'));
  return fail(`${none}${belowPart(below)}`, stepTo(thenAgain(`cd ${below[0]}, where a law is`, 'doctor')), [WRITE_BY_HAND]);
}

function summaryOf({ types, rules }: Law, { scripts, reviewers }: Kinds): string {
  let count = 0;
  walk(types, () => count++);
  return `.lawcheck/law.yaml: ${plural(count, 'type')}, ${plural(rules.size, 'rule')} (${scripts.size} script, ${reviewers.size} reviewer)`;
}

export function lawRow(inputs: Inputs, found: Found): Row {
  const { tools } = inputs;
  const { root } = found;
  if (root === null) return rowOfNoLaw(inputs);
  const read = lawErrors(tools, root);
  if ('errors' in read) return failOf(read.errors, tools.hide);
  const rules = ruleFileErrors(tools, root, read.law);
  found.files = rules.files;
  found.read = rules.read;
  if (rules.errors.length > 0) return failOf(rules.errors, tools.hide);
  found.law = read.law;
  found.kinds = rules.kinds;
  const summary = summaryOf(read.law, rules.kinds);
  if (!isLawIgnored(tools.disk, root, rules.files)) return ok(summary);
  const next = thenAgain(`remove the line that ignores ${LAW}, as \`git check-ignore -v ${LAW}\` shows`, 'doctor');
  return note(`${summary}; git ignores it, so no other checkout has the law`, stepTo(next));
}

// The program each runner starts first; its install line is the one the runner table of docs/config.md gives.
const RUNNER_PROGRAMS: Record<string, string> = { global: 'lawcheck', npx: 'npx', pnpm: 'pnpm', yarn: 'yarn', bun: 'bun' };

// What a run may hold and, in brackets, what says so: the setting, the memory of this machine or container, or the default.
function memoryPart(machine: MachineDoor, asked: number | null): string {
  const { total, bound } = machine.memory(asked);
  const here = `this machine has ${mib(Math.floor(total / MiB) * MiB)}`;
  const isCut = bound < (asked === null ? MEMORY_BYTES : asked * MiB);
  const from = asked === null ? (isCut ? here : 'the default') : isCut ? `${CONFIG} asks for ${asked}, and ${here}` : CONFIG;
  return `; memory ${mib(bound)} (${from})`;
}

export function configRow({ tools, programAt }: Inputs, found: Found): Row {
  const root = present(found.root);
  const read = configErrors(tools, root);
  if ('errors' in read) return failOf(read.errors, tools.hide);
  const unnamed = found.law === null ? [] : reviewerNameErrors(found.law, read, present(found.kinds).scripts);
  if (unnamed.length > 0) return failOf(unnamed, tools.hide);
  found.config = read.config;
  found.named = read.named;
  found.baseSetting = read.baseSetting;
  const overridden = overriddenBy(read);
  const reviewer = reviewersInForce(read) ?? 'no reviewer set';
  const memory = memoryPart(tools.machine, read.memory);
  const text = configText(tools.disk, root);
  if (text === null) return ok(`no .lawcheck/config.yaml; ${overridden ? reviewer : 'every setting has its default'}${memory}`);
  const named = runnerLine(text)?.value ?? '';
  const program = RUNNER_PROGRAMS[named];
  const at = program === undefined ? null : programAt(program);
  if (program !== undefined && at === null) {
    const next = thenAgain(`install ${program}, or ask the user to set runner to the way this repository starts Lawcheck`, 'doctor');
    return fail(`.lawcheck/config.yaml: runner ${named}, and ${program} is not on the PATH`, stepTo(next));
  }
  const runner = program === undefined ? '' : `; runner ${named}, ${program} at ${at}`;
  // With a value from a variable or config.local.yaml, each value names its place, so the line does not open with the name of one file.
  // With names, the line opens with their number, and the places stand by the values that came from elsewhere.
  return ok(`${overridden || read.named !== null ? '' : '.lawcheck/config.yaml: '}${reviewer}${runner}${memory}`);
}

// Ignored files stand apart, and so do files no reader takes by their names, so the first number says how much of the code has a type.
function typedPart({ readers }: Inputs['tools'], { files, typed, law }: Found): string {
  const siblings = readers.siblingsOf(files);
  const declared = new Map(typed.map(({ path, type }) => [path, languageOf(type)?.language]));
  const isCode = (path: string) => readers.readerOf(path, '', siblings, declared.get(path)).reader;
  const { ignored } = present(law);
  const judged = files.filter((path) => !ignored.matches(path));
  const code = judged.filter(isCode).length;
  const typedCode = typed.filter(({ path }) => isCode(path)).length;
  const other = typed.length - typedCode;
  const left = files.length - judged.length;
  const have = (files: number) => (files === 1 ? 'has' : 'have');
  const parts = [`${count(typedCode)} of ${count(code)} code file${code === 1 ? '' : 's'} ${have(typedCode)} a type`];
  if (code === 0) parts[0] = other === 0 ? 'no file has a type' : `${count(other)} file${other === 1 ? '' : 's'} ${have(other)} a type, and none is code`;
  else if (other > 0) parts.push(`${count(other)} other file${other === 1 ? '' : 's'} ${have(other)} one`);
  if (left > 0) parts.push(left === 1 ? '1 file is ignored' : `${count(left)} files are ignored`);
  return parts.join('; ');
}

export function typesRow(inputs: Inputs, found: Found): Row {
  const { tools } = inputs;
  const { files } = found;
  const { hide } = tools;
  const { typed, errors } = typingErrors(tools, { root: present(found.root), law: present(found.law), files, read: present(found.read) });
  if (errors.length > 0) return failOf(errors, hide);
  found.typed = typed;
  return ok(typedPart(tools, found));
}
