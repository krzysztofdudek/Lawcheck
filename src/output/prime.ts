import { walk } from '../core/law/law.js';
import type { Law, TypeDef } from '../core/law/law.js';
import { mayUsePart } from '../core/law/may-use.js';
import { ruleKind } from '../core/law/rule-files.js';
import type { Kinds } from '../core/law/rule-files.js';
import type { Hide } from '../core/review/masking.js';
import { RUNNER_COMMANDS } from '../core/settings/runners.js';
import type { Runner } from '../core/settings/runners.js';
import { plural, points } from '../core/text/numbers.js';
import { MARKER } from '../core/waivers/waivers.js';
import { documentOf, shownWith } from './safe.js';
import type { Shown } from './safe.js';

const PLAIN_PLAN = 'the file types and the rules each type keeps';
const PLAN_WITH_USES = 'the file types, the rules each type keeps, and which types may use which';

export const NO_REVIEWER = '- not-reviewed: no reviewer is set in .lawcheck/config.yaml, so a plain lawcheck check and CI fail on every file a reviewer rule judges; tell the user once, since setting a reviewer is the user\'s decision.';

export function firstPart(reviewers: boolean, mayUse: boolean, folders = false, noReviewer = false): string {
  return [
    `Lawcheck checks this repository's code against its law: ${mayUse ? PLAN_WITH_USES : PLAIN_PLAN}. The law is .lawcheck/law.yaml; rule files are in .lawcheck/rules/.`,
    '',
    'How to work here',
    '- Before you create a file, or first edit a file of a type new to you: lawcheck explain <path>',
    '- After you change code: lawcheck check. If it says "no base", run lawcheck check --base <the branch you started from>.',
    '- Exit 0: nothing blocks; warnings are advisory. Exit 1: the code breaks the law; fix the code. Exit 2: Lawcheck or the law is broken; fix what the error names, not the code.',
    '- Never report work as done while lawcheck check exits 1.',
    "- A failing run ends with a next line; do what it says. When it asks for something listed below as the user's, or a finding cannot be fixed in the code, ask the user.",
    ...(reviewers ? [noReviewer ? NO_REVIEWER : '- not-reviewed: fix every other finding first, then run lawcheck check --review'] : []),
    '- A plain check judges only changed files. After you change the law or a rule file, run lawcheck check --full and tell the user how many findings it lists outside your change.',
    '- Findings outside your change are debt. Leave them unless the user asks.',
    '',
    "Only on the user's word",
    `- a waiver comment: ${MARKER} <rule> -- <reason> (lawcheck docs waivers), or taking a rule off a type`,
    '- deleting a rule, or changing its status or its why',
    ...(mayUse ? ['- widening may_use'] : []),
    ...(folders ? ['- adding a pattern to ignored, or taking one from required'] : mayUse ? ['- adding a pattern to ignored'] : []),
    ...(reviewers ? ['- lawcheck check --review --again, or --max-calls above reviewer.max_calls'] : []),
    '- any edit of .lawcheck/verdicts or of .lawcheck/config.yaml',
    '',
    'You may, unasked',
    '- add a type for a new kind of file, or make a type finer',
    `- write a rule the user asked for, and try it first: lawcheck try <rule> <files>; before a script rule reads the syntax tree, run lawcheck explain <path> --tree on a real file of that language${reviewers ? '; a reviewer rule pays one call per file, so add --dry-run first' : ''}`,
    '',
  ].join('\n');
}

export const NO_LAW = [
  'Lawcheck is installed, and this directory has no law (.lawcheck/law.yaml here or above).',
  'Start one only when the user asks for a law here, and then follow lawcheck docs agent-setup.',
  '',
].join('\n');

const GIT_IGNORES_LAW = 'Git ignores .lawcheck/law.yaml, so no commit carries the law and no other checkout has it; tell the user once, and git check-ignore -v .lawcheck/law.yaml shows the line that ignores it';

const BUDGET = 8000;
const MORE = 'More: lawcheck docs';
const SHORTENED = 'shortened to fit; lawcheck explain --type <id> shows a type in full, lawcheck explain --rule <id> a rule';

export function cutTo60(text: string): string {
  const points = [...text];
  return points.length > 60 ? points.slice(0, 59).join('') + '…' : text;
}

function typeLine(type: TypeDef, depth: number, step: number, shown: Shown): string {
  const short = step >= 3 && depth > 0;
  const parts = [type.id];
  if (!short) {
    parts.push(shown(type.paths.join(', ')));
    if (type.expression !== null) parts.push(`content: ${shown(type.expression)}`);
  }
  if (type.about !== null) parts.push(shown(step >= 2 ? cutTo60(type.about) : type.about));
  if (type.rules.length > 0) parts.push(`rules: ${type.rules.join(', ')}`);
  const mayUse = mayUsePart(type);
  if (mayUse !== null) parts.push(`may use: ${mayUse}`);
  return '  '.repeat(depth) + parts.join('  ');
}

function listed(law: Law): Set<string> {
  const out = new Set<string>();
  walk(law.types, (type) => type.rules.forEach((rule) => out.add(rule)));
  return out;
}

function ruleLine({ law, kinds }: Primed, id: string, onTypes: Set<string>, step: number): string {
  const rule = law.rules.get(id)!;
  const parts = [id, ruleKind(kinds, id)];
  if (rule.status === 'advisory') parts.push('advisory');
  if (!onTypes.has(id)) parts.push('on no type');
  if (step < 3) parts.push(step >= 2 ? cutTo60(rule.why) : rule.why);
  return parts.join('  ');
}

function rootLine(type: TypeDef, shown: Shown): string {
  const parts = [type.id, type.paths.join(', ')];
  if (type.expression !== null) parts.push(`content: ${type.expression}`);
  if (type.about !== null) parts.push(shown(cutTo60(type.about)));
  let subtypes = 0;
  const rules = new Set(type.rules);
  walk(type.types, (sub) => {
    subtypes++;
    sub.rules.forEach((rule) => rules.add(rule));
  });
  if (subtypes > 0) parts.push(`subtypes: ${subtypes}`);
  if (rules.size > 0) parts.push(`rules: ${rules.size}`);
  return parts.join('  ');
}

function header({ law, ignoredByGit = false }: Primed, shown: Shown): string {
  let count = 0;
  walk(law.types, () => count++);
  const lines = [`The law here: ${plural(count, 'type')}, ${plural(law.rules.size, 'rule')}`];
  if (ignoredByGit) lines.push(GIT_IGNORES_LAW);
  if (law.required.patterns.length > 0) lines.push(`Every file under ${shown(law.required.patterns.join(', '))} needs a type; a file with none is untyped-file`);
  if (law.ignored.patterns.length > 0) lines.push(`Left out of the law: ${shown(law.ignored.patterns.join(', '))}`);
  return lines.join('\n');
}

interface Parts {
  // The working rules and the head of the law, which every step prints whole.
  top: string;
  types: string[];
  rules: string[];
  last: string;
}

function assemble({ top, types, rules, last }: Parts): string {
  return [top, ...types, '', 'Rules', ...rules, '', last, ''].join('\n');
}

// What a runner other than the global one adds to the first line.
export function startLine(runner: string): string {
  if (runner === 'global' || !Object.hasOwn(RUNNER_COMMANDS, runner)) return '';
  return ` Start it here as: ${RUNNER_COMMANDS[runner as Runner].words.join(' ')}`;
}

function withStart(first: string, start: string): string {
  const end = first.indexOf('\n');
  return first.slice(0, end) + start + first.slice(end);
}

export interface Primed {
  law: Law;
  kinds: Kinds;
  hide: Hide;
  budget?: number;
  start?: string;
  noReviewer?: boolean;
  ignoredByGit?: boolean;
}

function topOf(primed: Primed, shown: Shown): string {
  const { law, kinds, start = '', noReviewer = false } = primed;
  let mayUse = false;
  walk(law.types, (type) => {
    if (type.mayUse !== null) mayUse = true;
  });
  const folders = law.required.patterns.length > 0 || law.ignored.patterns.length > 0;
  const reviewers = [...law.rules.keys()].some((id) => ruleKind(kinds, id) === 'reviewer');
  return `${withStart(firstPart(reviewers, mayUse, folders, noReviewer), start)}\n${header(primed, shown)}`;
}

// Past the third step the types are the roots alone and the rules their ids alone, as many of each as fit.
function rootsThatFit(top: string, roots: string[], ids: string[], fits: (text: string) => boolean): string {
  const render = (count: number, idsLine: string) => {
    const types = roots.slice(0, count);
    if (count < roots.length) types.push(`... and ${plural(roots.length - count, 'more root type')}`);
    return assemble({ top, types, rules: idsLine === '' ? [] : [idsLine], last: SHORTENED });
  };
  let idsLine = ids.join(', ');
  if (!fits(render(0, idsLine))) {
    let kept = ids.length - 1;
    const shortened = (k: number) => `${ids.slice(0, k).join(', ')}, and ${ids.length - k} more`;
    while (kept > 0 && !fits(render(0, shortened(kept)))) kept--;
    idsLine = kept === 0 ? '' : shortened(kept);
  }
  let count = 0;
  while (count < roots.length && fits(render(count + 1, idsLine))) count++;
  return render(count, idsLine);
}

export function primeText(primed: Primed): { text: string; step: number } {
  const { law, hide, budget = BUDGET } = primed;
  const shown = shownWith(hide);
  const top = topOf(primed, shown);
  const onTypes = listed(law);
  const ids = [...law.rules.keys()];
  const fits = (text: string) => points(text) <= budget;
  for (const step of [1, 2, 3]) {
    const types: string[] = [];
    walk(law.types, (type, depth) => types.push(typeLine(type, depth, step, shown)));
    const rules = ids.map((id) => ruleLine(primed, id, onTypes, step));
    const text = assemble({ top, types, rules, last: step === 1 ? MORE : SHORTENED });
    if (fits(text)) return { text, step };
  }
  const roots = law.types.map((type) => rootLine(type, shown));
  return { text: rootsThatFit(top, roots, ids, fits), step: 4 };
}

// step is how far the law was shortened to fit, or null when there is no law.
export function primeJson(text: string, step: number | null): string {
  return documentOf({ schema: 'lawcheck-prime/0', text, step, characters: points(text) });
}

// The primer of a law that could not be read: the working rules of a law with every part, then the errors.
export function unreadLawText(start: string, errors: string): string {
  return `${withStart(firstPart(true, true), start)}\n${errors}`;
}
