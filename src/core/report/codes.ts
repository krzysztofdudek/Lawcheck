import { count, mib } from '../text/numbers.js';
import { FILE_TEXT_BYTES } from './limits.js';
import { andThen, raiseStep, thenAgain, thenCheck, withoutFile } from './next-steps.js';
import type { SettingPlaces } from './next-steps.js';

// What a next step may name: the place and the message of what was found, and the command that ran, or null when the program was started without one.
export interface Found {
  file: string | null;
  line?: number | null;
  message: string;
  command: string | null;
  from?: SettingPlaces;
}

// The kinds of the table in docs/codes.md: a code ends the run with exit 2, or names a finding of its report.
export type Kind = 'exit 2' | 'finding';

export interface CodeEntry {
  kind: Kind;
  why: string;
  // The step for an error or a finding that brings none of its own.
  next: (found: Found) => string;
}

const ASK_THE_REST = 'run the same command again; what was answered is kept, so it asks only the rest';

function nameOfCommand({ command }: Found): string {
  return command ?? 'check';
}

function report(found: Found): string {
  return `run lawcheck ${nameOfCommand(found)} again, and report the error if it stays`;
}

export function fixPlace({ file, line }: Pick<Found, 'file' | 'line'>): string {
  return `fix ${placeOf(file, line)}`;
}

function usageNext({ command }: Found): string {
  return command === null
    ? 'run lawcheck as its usage line says: lawcheck --help'
    : `run lawcheck ${command} as its usage line says: lawcheck ${command} --help`;
}

function reviewerNext({ message }: Found): string {
  if (!/\bHTTP 40[13]\b/.test(message)) return ASK_THE_REST;
  return andThen('check the reviewer key in the environment', ASK_THE_REST);
}

function tooLargeNext({ file, message, from }: Found): string {
  const held = /holds (\d+) characters/.exec(message);
  const enough = held === null ? '' : ` to ${held[1]} or more`;
  const askTheUserToRaise = `${raiseStep('max_chars', from)}${enough}`;
  return `split ${file}, or ${askTheUserToRaise}`;
}

// The message of step-too-slow ends with the step, which stands after the first colon.
function slowStepNext(found: Found): string {
  const step = found.message.slice(found.message.indexOf(': ') + 2);
  const command = nameOfCommand(found);
  if (found.file !== null) return thenAgain(withoutFile(found.file, step), command);
  if (step.startsWith('typing ')) return thenAgain(`simplify the content pattern that backtracks on ${step.slice('typing '.length)}`, command);
  if (step.startsWith('running git ')) return thenAgain(`run ${step.slice('running '.length)} by hand to see what it waits for`, command);
  return `run lawcheck ${command} again with fewer programs beside it, and report it if it stays`;
}

export function placeOf(file: string | null, line: number | null | undefined): string | null {
  if (file === null) return null;
  return line === null || line === undefined ? file : `${file}:${line}`;
}

const CODE_TABLE = {
  'waiver-unknown-rule': { kind: 'finding', why: 'a waiver that names no rule of the law waives nothing', next: fixPlace },
  'waiver-without-reason': { kind: 'finding', why: 'a waiver without a reason cannot be weighed later', next: fixPlace },
  'waiver-unused': { kind: 'finding', why: 'a waiver that drops nothing would hide the next finding on its line', next: fixPlace },
  usage: { kind: 'exit 2', why: 'the tool does only what its usage line says', next: usageNext },
  'unsupported-environment': { kind: 'exit 2', why: 'Lawcheck answers only where its rules and readers are known to run', next: report },
  'not-initialized': { kind: 'exit 2', why: 'without a law there is nothing to check the code against', next: () => thenCheck('write .lawcheck/law.yaml at the root of the code to check') },
  'no-git': { kind: 'exit 2', why: 'the files and the change come from git', next: (at) => `run lawcheck ${nameOfCommand(at)} inside a git work tree, with git on the PATH` },
  'law-invalid': { kind: 'exit 2', why: 'a misspelled key changes the law without a word', next: () => thenCheck('fix .lawcheck/law.yaml') },
  'rule-missing-file': { kind: 'exit 2', why: 'a rule without its file would never be checked', next: () => thenCheck('ask the user to write the rule files the law names or to take their rules out of the law') },
  'rule-file-without-entry': { kind: 'exit 2', why: 'a rule file that the law does not name never runs', next: ({ file }) => thenCheck(`add a rule for ${file} to the law, or move the file to .lawcheck/rules/lib/`) },
  'file-unreadable': { kind: 'exit 2', why: 'a file that cannot be read cannot be typed or judged', next: ({ file }) => thenCheck(`make ${file} readable`) },
  'file-changed': { kind: 'exit 2', why: 'findings over two versions of a file hold for neither', next: (at) => `run lawcheck ${nameOfCommand(at)} again once nothing writes to ${at.file ?? 'the file named'}` },
  'type-overlap': { kind: 'exit 2', why: 'a file has one type, so the rules that bind it are never in doubt', next: () => thenCheck('narrow the paths or content of the types that overlap in .lawcheck/law.yaml') },
  'base-unreachable': { kind: 'exit 2', why: 'without its base a change cannot be told from debt', next: () => 'pass --base with a branch or a commit that exists here' },
  'law-from-unreachable': { kind: 'exit 2', why: 'a change judged by the law of a commit needs that law', next: report },
  'law-from-packages': { kind: 'exit 2', why: 'a change judged by the law of a commit cannot supply the code that law runs', next: report },
  'runner-failed': { kind: 'exit 2', why: 'a runner that does not start says nothing about the rules', next: () => thenCheck('reinstall Lawcheck') },
  'rule-crashed': { kind: 'exit 2', why: 'a broken rule says nothing about the code', next: ({ file }) => thenCheck(`fix ${file}`) },
  'link-outside-root': { kind: 'exit 2', why: 'a script rule reads nothing outside the work tree, and a link that leads out of it would let it', next: ({ file }) => thenCheck(`remove the link ${file}, or let it lead inside the work tree`) },
  'path-unsupported': { kind: 'exit 2', why: 'a script rule reads nothing outside the root and Lawcheck\'s folder, and the runner can keep that only on such a path', next: () => `${thenCheck('move the repository, or Lawcheck itself, to a path with no * or backslash')}; Lawcheck grants a rule read access to its own folder for the readers it ships, so that path must be as plain as the root` },
  internal: { kind: 'exit 2', why: 'a fault of Lawcheck says nothing about the code', next: report },
  'not-reviewed': { kind: 'finding', why: 'a reviewer rule says nothing about content it has not judged', next: fixPlace },
  'too-large-to-review': { kind: 'finding', why: 'the reviewer is never sent more than reviewer.max_chars characters', next: tooLargeNext },
  'config-invalid': { kind: 'exit 2', why: 'a misspelled setting changes what a run does without a word', next: () => thenCheck('ask the user to fix .lawcheck/config.yaml') },
  'reviewer-not-configured': { kind: 'exit 2', why: 'reviewer rules need a reviewer to judge them', next: report },
  'too-many-reviews': { kind: 'exit 2', why: 'reviewer.max_calls bounds what one run spends', next: report },
  'reviewer-unreachable': { kind: 'exit 2', why: "without the reviewer's answer a reviewer rule says nothing", next: reviewerNext },
  'reviewer-bad-answer': { kind: 'exit 2', why: 'an answer that is no verdict cannot be recorded', next: () => ASK_THE_REST },
  'not-a-signer': { kind: 'exit 2', why: 'a pass counts only with the signature of a signer the law names', next: report },
  'forbidden-use': { kind: 'finding', why: "a type's may_use names every type its files may use", next: fixPlace },
  'uses-not-read': { kind: 'finding', why: 'a restriction that cannot be checked is not shown as kept', next: fixPlace },
  'untyped-file': { kind: 'finding', why: 'a file that no type takes is judged by no rule, so a folder under required may hold none', next: ({ file }) => `give ${file} a type: move it where a type's paths take it, or add a type for it to .lawcheck/law.yaml` },
  'parser-failed': { kind: 'exit 2', why: 'a file whose uses were not read is not taken to use nothing', next: report },
  'hook-in-the-way': { kind: 'exit 2', why: 'Lawcheck changes no hook and no job that is there, since that could switch one off', next: () => thenAgain('move what is in the way', 'guard') },
  'already-initialized': { kind: 'exit 2', why: 'a second law would split one repository\'s rules between two files', next: report },
  // Leaving a file out of the check is the user's decision, never the agent's: this next step says "ask the user to leave it out".
  'file-too-large': { kind: 'exit 2', why: 'a file is read as one text, and one text may hold only so much', next: ({ file }) => thenCheck(`make ${file} hold at most ${count(FILE_TEXT_BYTES)} bytes, or ask the user to leave it out of the types with a pattern that starts with ! in .lawcheck/law.yaml`) },
  'too-many-findings': { kind: 'exit 2', why: 'a run holds every finding in memory, so it may hold only so many', next: () => thenCheck(`make the rules return fewer findings, or ask the user to narrow the types that list them`) },
  'rules-too-slow': { kind: 'exit 2', why: 'a run that never ends gives no answer', next: () => thenCheck(`make the slow rules faster, or ask the user to narrow the types that list them`) },
  'file-unwritable': { kind: 'exit 2', why: 'what Lawcheck cannot write is lost, so the run cannot say it is done', next: (at) => thenAgain(`make ${at.file ?? 'the place named'} writable`, nameOfCommand(at)) },
  stopped: { kind: 'exit 2', why: 'a run stopped before its end says nothing about the code', next: (at) => `run lawcheck ${nameOfCommand(at)} again and let it end` },
  'memory-too-large': { kind: 'exit 2', why: 'a run past its memory would be ended by the system', next: report },
  'step-too-slow': { kind: 'exit 2', why: 'a step that never ends gives no answer, so one step of a run has a limit of time', next: slowStepNext },
} as const satisfies Record<string, CodeEntry>;

export type Code = keyof typeof CODE_TABLE;

type OfKind<K extends Kind> = { [C in Code]: (typeof CODE_TABLE)[C]['kind'] extends K ? C : never }[Code];

export type FindingCode = OfKind<'finding'>;

// Under try, which reports no findings of its own, a prompt that is too large ends the run.
export type ErrorCode = OfKind<'exit 2'> | 'too-large-to-review';

export const CODES: ReadonlySet<string> = new Set(Object.keys(CODE_TABLE));

function isEveryWhy(table: Record<string, string>): table is Record<Code, string> {
  return Object.keys(CODE_TABLE).every((code) => code in table);
}

function whyOfEveryCode(): Record<Code, string> {
  const table = Object.fromEntries(Object.entries(CODE_TABLE).map(([code, { why }]) => [code, why]));
  if (!isEveryWhy(table)) throw new Error('a code of the table has no why');
  return table;
}

export const WHY = whyOfEveryCode();

export function isCode(code: string): code is Code {
  return CODES.has(code);
}

export function entryOf(code: Code): CodeEntry {
  return CODE_TABLE[code];
}
