import { parse } from 'yaml';
import { folderBelow } from '../text/folders.js';
import { best, doubted, NONE, readScript } from './shell-check.js';
import type { Law, Read } from './shell-check.js';

// What the files of CI services and hook tools say about one law.
type Node = Record<string, unknown>;

const nodeOf = (value: unknown): Node => (typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {});
const yamlList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

// The folder a file names, from the top; null for one that a variable makes.
function statedFolder(value: unknown): string | null {
  if (value === undefined) return '';
  const text = textOf(value);
  if (text === null || text.includes('$') || text.startsWith('/')) return null;
  return folderBelow('', text);
}

function yamlFile(text: string): Node | null {
  try {
    return nodeOf(parse(text, { merge: true }));
  } catch {
    // What is no YAML is looked through line by line.
    return null;
  }
}

// A file that cannot be parsed, or is in a form not read here, may still run the check.
function unread(text: string): Read {
  const line = text.split('\n').find((one) => /lawcheck[^#]*check/.test(one) && !one.trimStart().startsWith('#'));
  return line === undefined ? NONE : { state: 'unknown', line: line.trim() };
}

interface Stated {
  text: string;
  folder: string | null;
  errexit: boolean;
  // Why a run of it may not happen, as the file writes it.
  maybe: string | null;
}

function statedRead({ text, folder, errexit, maybe }: Stated, law: Law): Read {
  const read = readScript({ text, folder, errexit }, law);
  return maybe === null ? read : doubted(read, maybe);
}

const statedKey = (node: Node, keys: string[]): string | null => {
  const key = keys.find((one) => node[one] !== undefined);
  return key === undefined ? null : `${key}: ${JSON.stringify(node[key])}`;
};

const EVENTS = ['pull_request', 'pull_request_target', 'push', 'merge_group'];

function workflowSteps(file: Node, law: Law): Read[] {
  const on = file.on;
  const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(nodeOf(on));
  const never = events.some((event) => EVENTS.includes(String(event))) ? null : `on: ${JSON.stringify(on)}`;
  const folder = (node: Node): unknown => nodeOf(nodeOf(node.defaults).run)['working-directory'];
  return Object.values(nodeOf(file.jobs)).flatMap((value) => {
    const job = nodeOf(value);
    if (job['continue-on-error'] === true) return [];
    return yamlList(job.steps).map(nodeOf).flatMap((step) => {
      const text = textOf(step.run);
      if (text === null || step['continue-on-error'] === true) return [];
      const shell = textOf(step.shell);
      const strange = shell === null || /^(ba)?sh$/.test(shell) ? null : `shell: ${shell}`;
      const maybe = never ?? statedKey(job, ['if']) ?? statedKey(step, ['if']) ?? strange;
      const stated = { text, folder: statedFolder(step['working-directory'] ?? folder(job) ?? folder(file)), errexit: true, maybe };
      return [statedRead(stated, law)];
    });
  });
}

function gitlabJobs(file: Node, law: Law): Read[] {
  return Object.entries(file).flatMap(([name, value]) => {
    const job = nodeOf(value);
    const script = typeof job.script === 'string' ? [job.script] : yamlList(job.script).flat().filter((line) => typeof line === 'string');
    if (script.length === 0 || job.allow_failure === true) return [];
    const maybe = name.startsWith('.') ? `${name}:` : job.when === 'manual' || job.when === 'never' ? `when: ${job.when}` : null;
    const before = yamlList(job.before_script).filter((line) => typeof line === 'string');
    return [statedRead({ text: [...before, ...script].join('\n'), folder: '', errexit: true, maybe }, law)];
  });
}

// An Azure step stands in steps, under jobs and stages of any depth.
function azureSteps(value: unknown, law: Law, maybe: string | null): Read[] {
  if (Array.isArray(value)) return value.flatMap((one) => azureSteps(one, law, maybe));
  const node = nodeOf(value);
  if (node.continueOnError === true || node.enabled === false) return [];
  const doubt = maybe ?? statedKey(node, ['condition']);
  const text = textOf(node.script) ?? textOf(node.bash);
  if (text === null) return Object.values(node).flatMap((one) => (typeof one === 'object' ? azureSteps(one, law, doubt) : []));
  return [statedRead({ text, folder: statedFolder(node.workingDirectory), errexit: false, maybe: doubt }, law)];
}

export type CiKind = 'github' | 'gitlab' | 'azure';

export function ciRead(kind: CiKind, text: string, law: Law): Read {
  const file = yamlFile(text);
  if (file === null) return unread(text);
  if (kind === 'github') return best(workflowSteps(file, law));
  return best(kind === 'gitlab' ? gitlabJobs(file, law) : azureSteps(file, law, null));
}

export function lefthookRead(name: string, text: string, hook: string, law: Law): Read {
  const file = name.endsWith('.toml') ? null : yamlFile(text);
  if (file === null) return unread(text);
  const stated = nodeOf(file[hook]);
  const jobs = [...Object.values(nodeOf(stated.commands)), ...yamlList(stated.jobs)].map(nodeOf);
  return best(jobs.flatMap((job) => {
    const run = textOf(job.run);
    if (run === null || job.skip === true || stated.skip === true) return [];
    const maybe = statedKey(stated, ['skip', 'only']) ?? statedKey(job, ['skip', 'only', 'glob', 'files']);
    return [statedRead({ text: run, folder: statedFolder(job.root), errexit: false, maybe }, law)];
  }));
}

// pre-commit names a stage with or without pre-.
const stageOf = (stage: unknown): string => (String(stage).startsWith('pre-') ? String(stage) : `pre-${String(stage)}`);

export function preCommitRead(text: string, hook: string, law: Law): Read {
  const file = yamlFile(text);
  if (file === null) return unread(text);
  const hooks = yamlList(file.repos).flatMap((repo) => yamlList(nodeOf(repo).hooks)).map(nodeOf);
  return best(hooks.flatMap((one) => {
    const entry = textOf(one.entry);
    const stages = one.stages ?? file.default_stages;
    if (entry === null || (stages !== undefined && !yamlList(stages).map(stageOf).includes(hook))) return [];
    const args = yamlList(one.args).map(String);
    const filtered = statedKey(one, ['files', 'exclude', 'types', 'types_or']);
    const names = one.pass_filenames === false ? null : 'pass_filenames: true';
    return [statedRead({ text: [entry, ...args].join(' '), folder: '', errexit: false, maybe: filtered ?? names }, law)];
  }));
}
