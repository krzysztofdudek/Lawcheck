import { parse } from 'yaml';
import type { Hook } from './hook-texts.js';
import { CHECK_LINE, codeLines, commentless, isPlain, judges, SHAPES, toolPatterns } from './known-lines.js';
import type { Place, Shape } from './known-lines.js';

// Whether a hook or a job runs lawcheck check for one law: runs for a known shape, none for a file that never names it, and else unknown.
export type Read = { state: 'runs' } | { state: 'unknown'; line: string } | { state: 'none' };

export interface Law {
  // The folder of the law below the top.
  prefix: string;
  scripts: Record<string, string>;
}

export const NONE: Read = { state: 'none' };
const RUNS: Read = { state: 'runs' };

// The first line that may start the check: one that names lawcheck, or runs a script of the project that does.
function firstNaming(text: string, { scripts }: Law): string | null {
  const calls = Object.keys(scripts).filter((name) => scripts[name]?.includes('lawcheck') === true);
  const starter = /^(npm|pnpm|yarn|bun|run)$/;
  const runs = (line: string): boolean => {
    return line.split(/\s+/).some((word, at, words) => calls.includes(word) && starter.test(words[at - 1] ?? ''));
  };
  return codeLines(text).find((line) => line.includes('lawcheck') || runs(line)) ?? null;
}

function readAs(on: boolean, text: string, law: Law): Read {
  if (on) return RUNS;
  const line = firstNaming(text, law);
  return line === null ? NONE : { state: 'unknown', line };
}

const unquoted = (word: string): string => (word.startsWith("'") ? word.slice(1, -1).replaceAll("'\\''", "'") : word);

// The folder of the law a shape runs for, when the lines from at are that shape.
function matched({ lines }: Shape, text: string[], at: number): string | null {
  let folder = '';
  for (const [index, pattern] of lines.entries()) {
    const found = pattern.exec(text[at + index] ?? '');
    if (found === null) return null;
    if (found[1] !== undefined) folder = unquoted(found[1]);
  }
  return lines.length === 0 ? null : folder;
}

export interface Run {
  place: Place;
  // Where it starts, below the top; null when the file does not say.
  folder: string | null;
  // Whether what runs it stops at the first command that fails.
  errexit: boolean;
}

interface Walk {
  lines: string[];
  at: number;
  folder: string | null;
  errexit: boolean;
  on: boolean;
}

const HUSKY = '. "$(dirname -- "$0")/_/husky.sh"';
const FETCH = 'git fetch origin "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/remotes/origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"';

// A line the shapes know by itself. False for a line that is not one.
function knownLine(walk: Walk, line: string, place: Place): boolean {
  if (/^set -(e|eu|euo pipefail)$/.test(line)) walk.errexit = true;
  else if (place === 'ci' && /^cd "[^"$`\\]+"$/.test(line)) walk.folder = line.slice(4, -1);
  else return line === HUSKY || (place === 'ci' && line === FETCH);
  return true;
}

function shapeAt(walk: Walk, { prefix }: Law, place: Place): boolean {
  for (const shape of SHAPES) {
    if (!shape.places.includes(place)) continue;
    const found = matched(shape, walk.lines, walk.at);
    if (found === null) continue;
    // A shape that names no folder runs where the shell stands.
    const where = found === '' ? walk.folder : found;
    walk.on ||= where === prefix && (walk.errexit || !shape.needsErrexit);
    if (shape.moves) walk.folder = found;
    walk.at += shape.lines.length;
    return true;
  }
  return false;
}

// One line of its own: false when the text is past what the shapes know.
function plainLine(walk: Walk, { prefix }: Law, place: Place): boolean {
  const line = walk.lines[walk.at] ?? '';
  walk.at++;
  if (knownLine(walk, line, place)) return true;
  if (!isPlain(line)) return false;
  const check = CHECK_LINE.exec(commentless(line));
  const counts = check !== null && (check.at(-1) !== undefined || walk.errexit || walk.at === walk.lines.length);
  walk.on ||= counts && walk.folder === prefix && judges(line, place);
  return true;
}

const SHELL = /^#!\/(usr\/)?bin\/(env )?(ba)?sh( -e)?$/;

// Every line has to be a known one, since one that is not may leave before the check or swallow what it says.
export function readShell(text: string, law: Law, run: Run): Read {
  const shebang = text.startsWith('#!') ? (text.split('\n')[0] ?? '').trim() : null;
  if (shebang !== null && !SHELL.test(shebang)) return readAs(false, text, law);
  const lines = codeLines(text);
  const walk: Walk = { lines, at: 0, folder: run.folder, errexit: run.errexit || shebang?.endsWith(' -e') === true, on: false };
  while (walk.at < lines.length) {
    if (shapeAt(walk, law, run.place)) continue;
    if (!plainLine(walk, law, run.place)) return readAs(false, text, law);
  }
  return readAs(walk.on, text, law);
}

type Node = Record<string, unknown>;

const nodeOf = (value: unknown): Node => (typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {});
const yamlList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const only = (node: Node, keys: string[]): boolean => Object.keys(node).every((key) => keys.includes(key));
const strings = (value: unknown): string[] => [value].flat(2).filter((line) => typeof line === 'string');

function yamlFile(text: string): Node {
  try {
    return nodeOf(parse(text, { merge: true }));
  } catch {
    // What is no YAML holds no shape, and its lines are still looked through.
    return {};
  }
}

const folderSaid = (value: unknown): string | null => (value === undefined ? '' : typeof value === 'string' ? value.replace(/\/$/, '') : null);

// The pull request is what a job is for: a trigger that narrows it may never run.
function pullRequests(on: unknown): boolean {
  if (on === 'pull_request' || yamlList(on).includes('pull_request')) return true;
  const events = nodeOf(on);
  return 'pull_request' in events && only(nodeOf(events.pull_request), []);
}

const WORKFLOW_KEYS = ['name', 'run-name', 'on', 'permissions', 'env', 'concurrency', 'defaults', 'jobs'];
const JOB_KEYS = ['name', 'runs-on', 'steps', 'permissions', 'timeout-minutes', 'env', 'defaults'];
const STEP_KEYS = ['name', 'run', 'working-directory', 'env', 'id', 'shell', 'timeout-minutes'];

// A shell stated for every step may be one that goes on after a line that fails.
function stopping(node: Node): boolean {
  const { shell } = nodeOf(nodeOf(node.defaults).run);
  return shell === undefined || shell === 'bash' || shell === 'sh';
}

function githubOn(file: Node, law: Law): boolean {
  if (!only(file, WORKFLOW_KEYS) || !pullRequests(file.on) || !stopping(file)) return false;
  const folder = (node: Node): unknown => nodeOf(nodeOf(node.defaults).run)['working-directory'];
  return Object.values(nodeOf(file.jobs)).map(nodeOf).filter((job) => only(job, JOB_KEYS) && stopping(job)).some((job) => {
    return yamlList(job.steps).map(nodeOf).some((step) => {
      const shell = step.shell === undefined || step.shell === 'bash' || step.shell === 'sh';
      if (typeof step.run !== 'string' || !shell || !only(step, STEP_KEYS)) return false;
      const run: Run = { place: 'ci', folder: folderSaid(step['working-directory'] ?? folder(job) ?? folder(file)), errexit: true };
      return readShell(step.run, law, run).state === 'runs';
    });
  });
}

const GITLAB_KEYS = [
  'image', 'stage', 'variables', 'rules', 'script', 'before_script', 'after_script', 'tags', 'cache', 'artifacts', 'needs', 'services', 'timeout', 'retry',
];
const MERGE_REQUESTS = JSON.stringify([{ if: '$CI_PIPELINE_SOURCE == "merge_request_event"' }]);

function gitlabOn(file: Node, law: Law): boolean {
  if (['include', 'workflow', 'before_script'].some((key) => key in file) || !only(nodeOf(file.default), ['image', 'tags', 'cache'])) return false;
  return Object.entries(file).some(([name, value]) => {
    const job = nodeOf(value);
    const whenAsked = job.rules === undefined || JSON.stringify(job.rules) === MERGE_REQUESTS;
    if (name.startsWith('.') || !only(job, GITLAB_KEYS) || !whenAsked) return false;
    const script = [...strings(job.before_script), ...strings(job.script)].join('\n');
    return readShell(script, law, { place: 'ci', folder: '', errexit: true }).state === 'runs';
  });
}

const AZURE_STEP = ['script', 'bash', 'displayName', 'name', 'env', 'workingDirectory', 'timeoutInMinutes'];
const AZURE_GROUP = ['trigger', 'pr', 'pool', 'name', 'variables', 'job', 'stage', 'displayName', 'timeoutInMinutes', 'steps', 'jobs', 'stages'];

function azureOn(value: unknown, law: Law): boolean {
  const node = nodeOf(value);
  const script = node.script ?? node.bash;
  if (typeof script === 'string') {
    const run: Run = { place: 'ci', folder: folderSaid(node.workingDirectory), errexit: false };
    return only(node, AZURE_STEP) && readShell(script, law, run).state === 'runs';
  }
  // Any filter of pull requests may leave one out.
  if (!only(node, AZURE_GROUP) || node.pr !== undefined) return false;
  return [node.steps, node.jobs, node.stages].flatMap(yamlList).some((one) => azureOn(one, law));
}

export type CiKind = 'github' | 'gitlab' | 'azure';

const CI_ON: Record<CiKind, (file: Node, law: Law) => boolean> = { github: githubOn, gitlab: gitlabOn, azure: azureOn };

export function ciRead(kind: CiKind, text: string, law: Law): Read {
  // A base set for the job takes the place of the one of its change, wherever the file sets it.
  const based = codeLines(text).some((line) => line.includes('LAWCHECK_BASE'));
  return readAs(!based && CI_ON[kind](yamlFile(text), law), text, law);
}

// The command of a tool: one that guard prints, or one plain check of the law at the top.
function commandOn(command: string, hook: Hook, law: Law, folder: string | null): boolean {
  const found = toolPatterns(hook).map((pattern) => pattern.exec(command)).find((match) => match !== null);
  if (found !== undefined) return unquoted(found[1] ?? '') === law.prefix && folder === '';
  const enter = /^cd ([\w./-]+) && (.*)$/.exec(command);
  const check = enter?.[2] ?? command;
  const match = CHECK_LINE.exec(check);
  return match !== null && judges(check, hook) && (enter?.[1] ?? folder) === law.prefix;
}

export function lefthookRead(text: string, hook: Hook, law: Law): Read {
  const stated = nodeOf(yamlFile(text)[hook]);
  const jobs = [...Object.values(nodeOf(stated.commands)), ...yamlList(stated.jobs)].map(nodeOf);
  const on = only(stated, ['commands', 'jobs', 'parallel', 'piped', 'follow']) && jobs.some((job) => {
    return typeof job.run === 'string' && only(job, ['run', 'root', 'name']) && commandOn(job.run, hook, law, folderSaid(job.root));
  });
  return readAs(on, text, law);
}

// pre-commit names a stage with or without pre-.
const stageOf = (stage: unknown): string => (String(stage).startsWith('pre-') ? String(stage) : `pre-${String(stage)}`);

const PRE_COMMIT_KEYS = ['repos', 'default_stages', 'default_language_version', 'minimum_pre_commit_version', 'fail_fast', 'files', 'exclude', 'ci'];
const HOOK_KEYS = ['id', 'name', 'description', 'entry', 'language', 'language_version', 'pass_filenames', 'always_run', 'stages', 'verbose', 'require_serial'];

// pre-commit starts the entry with no shell, so a command with a shell in it is given to sh.
function entryCommand(entry: string): string {
  const shell = /^sh -c ('(?:[^']|'\\'')*')$/.exec(entry)?.[1];
  return shell === undefined ? entry : unquoted(shell);
}

export function preCommitRead(text: string, hook: Hook, law: Law): Read {
  const file = yamlFile(text);
  const local = yamlList(file.repos).map(nodeOf).filter((repo) => repo.repo === 'local');
  const on = only(file, PRE_COMMIT_KEYS) && local.flatMap((repo) => yamlList(repo.hooks)).map(nodeOf).some((one) => {
    const stages = one.stages ?? file.default_stages;
    const each = one.pass_filenames === false && one.always_run === true && one.language === 'system' && only(one, HOOK_KEYS);
    if (!each || typeof one.entry !== 'string' || (stages !== undefined && !yamlList(stages).map(stageOf).includes(hook))) return false;
    return commandOn(entryCommand(one.entry), hook, law, '');
  });
  return readAs(on, text, law);
}
