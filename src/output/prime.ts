import { walk } from '../core/law/law.js';
import type { Law } from '../core/law/law.js';
import { ruleKind } from '../core/law/rule-files.js';
import type { Kinds } from '../core/law/rule-files.js';
import { thenRun } from '../core/report/next-steps.js';
import { isRunner, RUNNER_COMMANDS } from '../core/settings/runners.js';
import { plural, points } from '../core/text/numbers.js';
import { MARKER } from '../core/waivers/waivers.js';
import { documentOf } from './safe.js';

export const NO_REVIEWER = '- not-reviewed: no reviewer is set in .lawcheck/config.yaml, so a plain lawcheck check and CI fail on every file a reviewer rule judges; tell the user once, since setting a reviewer is the user\'s decision.';

const ADVISORY = 'every reviewer rule here is advisory, so a missing review is a warning and blocks nothing';

const NO_REVIEWER_ADVISORY = `- not-reviewed: no reviewer is set in .lawcheck/config.yaml, and ${ADVISORY}; tell the user once, since setting a reviewer is the user\'s decision.`;

const GIT_IGNORES_LAW = 'Git ignores .lawcheck/law.yaml, so no commit carries the law and no other checkout has it; tell the user once, and git check-ignore -v .lawcheck/law.yaml shows the line that ignores it';

export interface PrimerCase {
  reviewers: boolean;
  mayUse: boolean;
  folders?: boolean;
  noReviewer?: boolean;
  advisoryReviewers?: boolean;
  // Absent when the law cannot be read, so there is nothing to count.
  counts?: { types: number; rules: number };
  ignoredByGit?: boolean;
  start?: string;
}

function opening({ counts, start = '', ignoredByGit = false }: PrimerCase): string[] {
  const here = counts === undefined ? '' : ` The law here: ${plural(counts.types, 'type')}, ${plural(counts.rules, 'rule')}.`;
  return [
    `Lawcheck checks this repository's code against its law: the types of its files, the rules each type keeps, and which types may use which. The law is .lawcheck/law.yaml, with one file for each rule in .lawcheck/rules/.${here}${start}`,
    ...(ignoredByGit ? [GIT_IGNORES_LAW] : []),
    '',
  ];
}

function reviewLine({ noReviewer = false, advisoryReviewers = false }: PrimerCase): string {
  if (noReviewer) return advisoryReviewers ? NO_REVIEWER_ADVISORY : NO_REVIEWER;
  if (!advisoryReviewers) return `- not-reviewed: ${thenRun('fix every other finding first', 'lawcheck check --review')}`;
  return `- not-reviewed: ${ADVISORY}. Each file costs one call to the reviewer: ${thenRun('ask the user first', 'lawcheck check --review')}`;
}

function howToWork(said: PrimerCase): string[] {
  return [
    'How to work here',
    '- Before you create or change a file, run lawcheck explain <path>, once for each file. It prints the type of the file, what that type may use and the rules it keeps. This text leaves them out.',
    '- After you change code, run lawcheck check. No plugin runs it for you, and a git hook or CI, where the repository has one, judges by the same check. If it says "no base", run lawcheck check --base <the branch you started from>.',
    '- Exit 0: nothing blocks, and warnings are advice. Exit 1: the code breaks the law, so fix the code. Exit 2: Lawcheck or the law is broken, so fix what the error names and not the code.',
    '- Never report work as done while lawcheck check exits 1.',
    "- A failing run ends with a next line. Do what it says. When it asks for something listed below as the user's, or a finding cannot be fixed in the code, ask the user.",
    ...(said.reviewers ? [reviewLine(said)] : []),
    '- A check blocks on what your change brings. Older findings are debt, also in a file you changed. Leave debt unless the user asks.',
    '- After you change the law or a rule file, run lawcheck check --full and tell the user how many findings of debt it lists.',
    '',
  ];
}

function theUsers({ reviewers, mayUse, folders = false }: PrimerCase): string[] {
  return [
    "Only on the user's word",
    `- a waiver comment: ${MARKER} <rule> -- <reason> (lawcheck docs waivers), or taking a rule off a type`,
    '- deleting a rule, or changing its status, its scope or its why',
    ...(mayUse ? ['- widening may_use'] : []),
    ...(mayUse || folders ? ['- adding a pattern to ignored, or taking one from required'] : []),
    ...(reviewers ? ['- lawcheck check --review --again, or --max-calls above reviewer.max_calls'] : []),
    '- any edit of .lawcheck/verdicts or of .lawcheck/config.yaml',
    '- lawcheck guard commit, push or ci',
    '',
  ];
}

function unasked({ reviewers }: PrimerCase): string[] {
  return [
    "You may, unasked, unless this project's instructions keep the law from you",
    '- add a type for a new kind of file, or make a type finer',
    '- write a rule the user asked for. Try it before it goes into the law: lawcheck try --rule-file <file> --types <ids>. Before a script rule reads the syntax tree, run lawcheck explain <path> --tree on a real file of that language. What a rule gets: lawcheck docs script-rules.',
    ...(reviewers ? ['- try a reviewer rule on one file: lawcheck try <rule> <file>, with --dry-run first, since each file pays one call'] : []),
    '',
  ];
}

export function primer(said: PrimerCase): string {
  return [...opening(said), ...howToWork(said), ...theUsers(said), ...unasked(said), 'More: lawcheck docs', ''].join('\n');
}

export const NO_LAW = [
  'Lawcheck is installed, and this directory has no law (.lawcheck/law.yaml here or above).',
  'Start one only when the user asks for a law here, and then follow lawcheck docs agent-setup.',
  '',
].join('\n');

export function startLine(runner: string): string {
  if (runner === 'global' || !isRunner(runner)) return '';
  return ` Start it here as: ${RUNNER_COMMANDS[runner].words.join(' ')}`;
}

export interface Primed {
  law: Law;
  kinds: Kinds;
  start?: string;
  noReviewer?: boolean;
  ignoredByGit?: boolean;
}

export function primeText({ law, kinds, ...said }: Primed): string {
  let types = 0;
  let mayUse = false;
  walk(law.types, (type) => {
    types++;
    if (type.mayUse !== null) mayUse = true;
  });
  const folders = law.required.patterns.length > 0 || law.ignored.patterns.length > 0;
  const reviewed = [...law.rules].filter(([id]) => ruleKind(kinds, id) === 'reviewer');
  const reviewers = reviewed.length > 0;
  const advisoryReviewers = reviewed.every(([, { status }]) => status === 'advisory');
  return primer({ ...said, reviewers, advisoryReviewers, mayUse, folders, counts: { types, rules: law.rules.size } });
}

export function primeJson(text: string): string {
  return documentOf({ schema: 'lawcheck-prime/0', text, characters: points(text) });
}

export function unreadLawText(start: string, errors: string): string {
  return `${primer({ reviewers: true, mayUse: true, start })}\n${errors}`;
}
