import { lstatSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { compileList, patternProblem } from './core/law/glob.js';
import type { Law } from './core/law/law.js';
import { parseLaw } from './core/law/parse-law.js';
import { ruleKinds } from './core/law/rule-files.js';
import type { Kinds } from './core/law/rule-files.js';
import { typeFiles } from './core/law/typing.js';
import type { Read, TypedFile } from './core/law/typing.js';
import { Internal, Stop, TextTooLarge, readError, readFailure, usage } from './core/report/errors.js';
import { CONFIG_BYTES, LAW_BYTES, RUN_TEXT_BYTES } from './core/report/limits.js';
import { CONFIG, LAW, LOCAL_CONFIG, VERDICTS, WRITTEN } from './core/report/paths.js';
import type { ErrorItem } from './core/report/shapes.js';
import type { ReviewerConfig, Sources } from './core/settings/settings.js';
import { decode } from './core/text/lines.js';
import { canonicalName, onDisk } from './core/text/names.js';
import { count, mib } from './core/text/numbers.js';
import { comparePaths } from './core/text/order.js';
import { changedPaths } from './adapters/git/change.js';
import { GitFailed, NoGit } from './adapters/git/git.js';
import { nestedReason, repositoryHolding } from './adapters/git/nested.js';
import { fetchCommand, gitNext, lawLeftOut } from './adapters/git/next-steps.js';
import { defaultBase, fetchesEveryBranch, hasHead, isShallow, listedPaths, listFiles, mergeBase, remoteNames, resolveCommit, workTreeProblem } from './adapters/git/questions.js';
import { ConfigTooLarge, readSettings } from './config.js';
import { FULL_NEXT, Unwritable, VerdictsUnreadable } from './verdicts.js';
import { keyEnvironment } from './keys.js';
import { readBounded, readWhole, startsBinary } from './limits.js';
import { git, record } from './thread.js';
import { createProvider } from './providers/index.js';

const GIT_FATAL = 128;

// A folder or a link to nothing at the law's place is a law that cannot be read, which the run then says; taking it for no law sends init and doctor to each other.
function holdsLaw(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EACCES';
  }
}

export function findRoot(cwd: string): string | null {
  let dir = resolve(cwd);
  for (;;) {
    if (holdsLaw(join(dir, LAW))) return realpathSync(dir);
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const BINARY = Uint8Array.of(0);

// A text file is read again each time it is asked for, and counted once, so a run never holds its bytes beside its text.
export function onceReader(root: string): Read {
  const known = new Map<string, typeof BINARY | Error | number>();
  let total = 0;
  return (path) => {
    const entry = known.get(path);
    if (entry instanceof Error) throw entry;
    if (entry === BINARY) return BINARY;
    try {
      const read = readBounded(onDisk(root, path), path);
      if (read.binary) {
        known.set(path, BINARY);
        return BINARY;
      }
      if (entry === undefined) {
        total += read.bytes.length;
        if (total > RUN_TEXT_BYTES) throw new TextTooLarge(path, total);
        known.set(path, read.bytes.length);
      }
      return read.bytes;
    } catch (error) {
      known.set(path, error as Error);
      throw error;
    }
  };
}

// The laws git lists below a folder that has none, as at the top of a monorepo whose law lives in one package.
export function lawsBelow(cwd: string): string[] {
  try {
    return [...listedPaths(git, cwd)].filter((path) => path.endsWith(`/${LAW}`)).map((path) => path.slice(0, -LAW.length - 1)).sort();
  } catch {
    return [];
  }
}

export const WRITE_BY_HAND = 'to govern this folder instead, write .lawcheck/law.yaml here by hand  (lawcheck docs first-law shows how)';

export function belowPart(folders: string[]): string {
  const shown = folders.slice(0, 3).join(', ') + (folders.length > 3 ? `, and ${folders.length - 3} more` : '');
  return `; the laws below it are in ${shown}`;
}

export function notInitialized(cwd?: string): ErrorItem {
  const below = cwd === undefined ? [] : lawsBelow(cwd);
  const message = `no ${LAW} in this directory or any above it`;
  const left = cwd === undefined ? null : lawLeftOut(git, cwd, LAW);
  if (left !== null) return { code: 'not-initialized', file: null, line: null, message: `${message}, though git's index lists ${left.path}: the sparse checkout leaves it out of the work tree`, next: left.next, command: left.command };
  if (below.length === 0) return { code: 'not-initialized', file: null, line: null, message };
  return { code: 'not-initialized', file: null, line: null, message: message + belowPart(below), next: `cd ${below[0]}, where a law is, then run lawcheck check` };
}

export function repoPath(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

export function fromCwd(root: string, cwd: string, word: string): string {
  if (word === '') throw usage('an empty path names no file');
  const path = repoPath(root, resolve(realpathSync(resolve(cwd)), word));
  if (path === '..' || path.startsWith('../') || isAbsolute(path)) throw usage(`the path '${word}' lies outside the root of the law`);
  return path === '' ? '.' : canonicalName(path);
}

export function locate(cwd: string): string {
  const root = findRoot(cwd);
  if (root === null) throw new Stop([notInitialized(cwd)]);
  return root;
}

export function requireGit(root: string): void {
  const problem = workTreeProblem(git, root);
  if (problem !== null) throw new Stop([noGit(root, problem)]);
}

export function noGit(dir: string, problem: string): ErrorItem {
  const fix = gitNext(dir, problem);
  return { code: 'no-git', file: null, line: null, message: problem, ...(fix === undefined ? {} : fix) };
}

function lawTooLarge(line: number, message: string): ErrorItem {
  return { code: 'file-too-large', file: LAW, line, message, next: `make ${LAW} hold less than its limits (1 MiB, 10,000 rules and 1,000 types), then run lawcheck check` };
}

export function lawErrors(root: string): { law: Law } | { errors: ErrorItem[] } {
  let source: Uint8Array;
  try {
    source = readWhole(join(root, LAW), LAW);
  } catch (error) {
    return { errors: [{ code: 'law-invalid', file: LAW, line: 1, message: `the law cannot be read (${readFailure(error)})` }] };
  }
  if (source.length > LAW_BYTES) {
    return { errors: [lawTooLarge(1, `the law holds ${count(source.length)} bytes, more than the ${mib(LAW_BYTES)} a law may hold`)] };
  }
  record.step('reading the law');
  const { law, problems } = parseLaw(decode(source));
  if (law === null) {
    if (linked(root, LAW)) return { errors: [{ code: 'law-invalid', file: LAW, line: null, message: LINKED(LAW) }] };
    return { errors: problems.map((p) => (p.tooLarge ? lawTooLarge(p.line, p.message) : { code: 'law-invalid', file: LAW, line: p.line, message: p.message })) };
  }
  return { law };
}

export const LINKED = (file: string) => `${file} is read through a symbolic link and is not valid; the message of a linked file shows none of its text`;

export function linked(root: string, file: string): boolean {
  try {
    return realpathSync(join(root, file)) !== join(root, file);
  } catch {
    return false;
  }
}

export function loadLaw(root: string): Law {
  const read = lawErrors(root);
  if ('errors' in read) throw new Stop(read.errors);
  return read.law;
}

export interface Configured {
  config: ReviewerConfig;
  from: Sources;
}

function tracked(root: string, file: string): boolean {
  try {
    lstatSync(join(root, file));
  } catch {
    return false;
  }
  return git.run(root, ['ls-files', '--error-unmatch', '--', file]).status === 0;
}

// committed is the text of config.yaml in another commit, for a law judged by --law-from; said ends each message about that text.
export function configErrors(root: string, committed?: { text: string | null; said: string }): Configured | { errors: ErrorItem[] } {
  // A config.local.yaml in git would reach every checkout, and under --law-from a change could bring one that sets the reviewer over the law of the base.
  if (tracked(root, LOCAL_CONFIG)) {
    const message = `git tracks ${LOCAL_CONFIG}, and Lawcheck reads that file only as the settings of one machine`;
    return { errors: [{ code: 'config-invalid', file: LOCAL_CONFIG, line: null, message, next: `ask the user to take it out of git with git rm --cached ${LOCAL_CONFIG}, or to move its settings into ${CONFIG}, then run lawcheck check` }] };
  }
  let configured: ReturnType<typeof readSettings>;
  try {
    configured = readSettings(root, keyEnvironment(), committed?.text);
  } catch (error) {
    if (!(error instanceof ConfigTooLarge)) throw error;
    const message = `the file holds ${count(error.bytes)} bytes, more than the ${mib(CONFIG_BYTES)} the config may hold`;
    return { errors: [{ code: 'file-too-large', file: error.file, line: null, message, next: `make ${error.file} smaller than ${mib(CONFIG_BYTES)}, then run lawcheck check` }] };
  }
  if ('problems' in configured) {
    const of = (file: string | null): string => (file === CONFIG && committed !== undefined ? committed.said : '');
    const files = [...new Set(configured.problems.map((p) => p.file))];
    const hidden = files.find((file) => file !== null && !(file === CONFIG && committed !== undefined) && linked(root, file));
    if (hidden != null) return { errors: [{ code: 'config-invalid', file: hidden, line: null, message: LINKED(hidden) }] };
    return {
      errors: configured.problems.map((p): ErrorItem => {
        const error: ErrorItem = { code: 'config-invalid', file: p.file, line: p.line, message: `${p.message}${of(p.file)}` };
        if (p.file === LOCAL_CONFIG) error.next = `ask the user to fix ${LOCAL_CONFIG}, then run lawcheck check`;
        if (p.file === null) error.next = `ask the user to set the variable as the message says or to unset it, then run lawcheck check`;
        return error;
      }),
    };
  }
  if (configured.config.provider !== null) createProvider(configured.config, keyEnvironment());
  return configured;
}

export function loadConfig(root: string): ReviewerConfig {
  return loadConfigured(root).config;
}

export function loadConfigured(root: string): Configured {
  const read = configErrors(root);
  if ('errors' in read) throw new Stop(read.errors);
  return read;
}

// The reviewer in force and where each of its values came from, as doctor and explain print it; the keys beyond provider and model are named only when a variable or config.local.yaml sets them.
export function reviewerInForce({ config, from }: Configured): string | null {
  if (config.provider === null) return null;
  const overridden = Object.values(from).some((source) => source !== CONFIG);
  const of = (key: keyof Sources): string => (overridden ? ` (${from[key]})` : '');
  const parts = [`reviewer ${config.provider}${of('provider')}`];
  if (config.model !== null) parts.push(`model ${config.model}${of('model')}`);
  const values = { timeout: config.timeout, temperature: config.temperature, max_chars: config.maxChars, parallel: config.parallel, max_calls: config.maxCalls };
  for (const key of ['timeout', 'temperature', 'max_chars', 'parallel', 'max_calls'] as const) {
    if (from[key] !== undefined && from[key] !== CONFIG) parts.push(`${key} ${values[key]} (${from[key]})`);
  }
  return parts.join(', ');
}

export interface RuleFiles {
  listed: Set<string>;
  files: string[];
  read: Read;
  kinds: Kinds;
}

function isLink(root: string, path: string): boolean {
  try {
    return lstatSync(onDisk(root, path)).isSymbolicLink();
  } catch {
    return false;
  }
}

export function workFiles(root: string): { listed: Set<string>; files: string[]; read: Read } {
  const listed = listedPaths(git, root);
  return { listed, files: listFiles(root, listed), read: onceReader(root) };
}

export function ruleFileErrors(root: string, law: Law): RuleFiles & { errors: ErrorItem[] } {
  const { listed, files, read } = workFiles(root);
  const kinds = ruleKinds(law, files, read, (path) => isLink(root, path));
  return { listed, files, read, kinds, errors: kinds.errors.length > 0 ? kinds.errors : kinds.unreadable };
}

export function loadRuleFiles(root: string, law: Law, withContext = true): RuleFiles {
  const loaded = ruleFileErrors(root, law);
  if (loaded.kinds.errors.length > 0) throw new Stop(loaded.kinds.errors);
  if (withContext && loaded.kinds.unreadable.length > 0) throw new Stop(loaded.kinds.unreadable);
  return loaded;
}

export function typingErrors(root: string, law: Law, files: string[], read: Read, extra: ErrorItem[] = []): { typed: TypedFile[]; untyped: string[]; errors: ErrorItem[] } {
  const { typed, untyped, unreadable: unreadableFiles, overlaps } = typeFiles(
    files.filter((path) => !WRITTEN.has(path)),
    law,
    { read, binaryAt: (path) => startsBinary(onDisk(root, path)), step: (path) => record.step(`typing ${path}`) },
  );
  const cannotRead = [...unreadableFiles];
  for (const item of extra) if (!cannotRead.some((known) => known.file === item.file)) cannotRead.push(item);
  if (cannotRead.length > 0) return { typed, untyped, errors: cannotRead };
  return { typed, untyped, errors: overlaps };
}

export function typeAll(root: string, law: Law, files: string[], read: Read, extra: ErrorItem[] = []): TypedFile[] {
  const { typed, errors } = typingErrors(root, law, files, read, extra);
  if (errors.length > 0) throw new Stop(errors);
  return typed;
}

export type BaseSource = '--base' | 'LAWCHECK_BASE' | 'origin/HEAD' | (typeof CI_BASES)[number]['variable'];

export interface Change {
  base: string | null;
  from: BaseSource | null;
  changed: Set<string>;
}

export function theChange(root: string, files: string[], option: string | null, env: NodeJS.ProcessEnv, full = false): Change {
  const head = hasHead(git, root);
  let base: string | null = option;
  let from: BaseSource | null = option === null ? null : '--base';
  if (base === null && env.LAWCHECK_BASE) {
    base = env.LAWCHECK_BASE;
    from = 'LAWCHECK_BASE';
  }
  if (base === null) {
    const given = ciBase(env);
    if (given !== null) {
      base = given.base;
      from = given.variable;
    }
  }
  if (base === null) {
    base = defaultBase(git, root);
    if (base !== null) from = 'origin/HEAD';
  }
  const unreachable = (message: string, next?: string, command?: string) =>
    new Stop([{ code: 'base-unreachable', file: null, line: null, message, ...(next === undefined ? {} : { next }), ...(command === undefined ? {} : { command }) }]);
  if (base === null) {
    if (!full && inCI(env)) {
      throw unreachable(
        'no base in this CI job: no --base, no LAWCHECK_BASE, no variable of the CI service for a pull request or push, and no origin/HEAD, and a check of the change without one would count every file as changed',
        `pass --base origin/<the branch the change goes into> or set LAWCHECK_BASE, with the history fetched (${FETCH_ALL}); or judge every file with lawcheck check --full`,
      );
    }
    return { base, from, changed: new Set(files) };
  }
  const taken = from === 'origin/HEAD' ? ', which origin/HEAD names,' : from !== null && from !== '--base' && from !== 'LAWCHECK_BASE' ? `, which ${from} names,` : '';
  const fromHead = from === 'origin/HEAD' ? 'pass --base with a branch or a commit that exists here, or point origin/HEAD at one with git remote set-head origin --auto' : undefined;
  const missing = (message: string) => {
    if (isShallow(git, root)) return unreachable(`${message}, and this clone is shallow`, ...fetchNext(root, base, true));
    const [next, command] = fetchNext(root, base, false);
    return command === undefined ? unreachable(message, fromHead, fromHead && 'git remote set-head origin --auto') : unreachable(`${message}; this clone did not fetch that branch`, next, command);
  };
  if (!head) throw unreachable(`the repository has no commit yet, so the base '${base}' cannot be reached`);
  const commit = resolveCommit(git, root, base);
  if (commit === null) {
    if (/^0{40}(0{24})?$/.test(base)) {
      throw unreachable(`the base '${base}' is git's commit of zeros, which a push of a new branch names as the commit before it`, 'pass --base with the branch the new one was made from, such as origin/main, then run lawcheck check');
    }
    if (base.endsWith('/')) {
      throw unreachable(`the base '${base}' names no commit here: the branch name after the last / is empty, as when the variable that should hold it is empty`, 'pass --base with a branch or a commit that exists here');
    }
    throw missing(`the base '${base}'${taken} names no commit here`);
  }
  const fork = mergeBase(git, root, commit);
  if (fork === null) {
    if (isShallow(git, root)) throw unreachable(`the base '${base}'${taken} shares no history with HEAD in this clone, which is shallow`, ...fetchNext(root, base, true));
    throw unreachable(`the base '${base}'${taken} shares no history with HEAD`, fromHead, fromHead && 'git remote set-head origin --auto');
  }
  const known = new Set(files);
  return { base, from, changed: new Set(changedPaths(git, root, fork).filter((path) => known.has(path))) };
}

// Variables that CI services set for every job, beside CI itself, which some leave out.
export const CI_VARIABLES = ['GITHUB_ACTIONS', 'GITLAB_CI', 'TF_BUILD', 'JENKINS_URL', 'BUILDKITE', 'CIRCLECI', 'TRAVIS', 'BITBUCKET_BUILD_NUMBER', 'TEAMCITY_VERSION', 'APPVEYOR', 'DRONE', 'CODEBUILD_BUILD_ID', 'BUILD_ID', 'WOODPECKER'];

const OFF = ['', '0', 'false', 'no', 'off'];

export function inCI(env: NodeJS.ProcessEnv): boolean {
  if (env.CI !== undefined) return !OFF.includes(env.CI.trim().toLowerCase());
  return CI_VARIABLES.some((name) => !OFF.includes((env[name] ?? '').trim().toLowerCase()));
}

const CI_BASES = [
  { service: 'GITHUB_ACTIONS', variable: 'GITHUB_BASE_REF', branch: true },
  { service: 'GITLAB_CI', variable: 'CI_MERGE_REQUEST_TARGET_BRANCH_NAME', branch: true },
  { service: 'GITLAB_CI', variable: 'CI_COMMIT_BEFORE_SHA', branch: false },
  { service: 'TF_BUILD', variable: 'SYSTEM_PULLREQUEST_TARGETBRANCH', branch: true },
] as const;

function ciBase(env: NodeJS.ProcessEnv): { base: string; variable: (typeof CI_BASES)[number]['variable'] } | null {
  if (env.CI !== undefined && OFF.includes(env.CI.trim().toLowerCase())) return null;
  for (const { service, variable, branch } of CI_BASES) {
    if (OFF.includes((env[service] ?? '').trim().toLowerCase())) continue;
    const value = (env[variable] ?? '').trim();
    if (value === '' || /^0+$/.test(value)) continue;
    return { base: branch ? `origin/${value.replace(/^refs\/heads\//, '')}` : value, variable };
  }
  return null;
}

const FETCH_ALL = 'fetch-depth: 0 in actions/checkout, GIT_DEPTH: 0 in GitLab CI, fetchDepth: 0 in Azure Pipelines';

function fetchNext(root: string, base: string, shallow: boolean): [string, string | undefined] {
  const remote = remoteNames(git, root).find((name) => base.startsWith(`${name}/`) && base.length > name.length + 1);
  const fetch = remote === undefined || (!shallow && fetchesEveryBranch(git, root, remote)) ? null : fetchCommand(git, root, { remote, branch: base.slice(remote.length + 1), shallow });
  if (fetch === null) return shallow ? [`fetch the history: git fetch --unshallow (${FETCH_ALL}), then run lawcheck check`, 'git fetch --unshallow'] : [`pass --base with a branch or a commit that exists here`, undefined];
  return [`fetch ${shallow ? 'the history' : 'the branch'}: ${fetch} (${FETCH_ALL}), then run lawcheck check`, fetch];
}

// git's own exit for a repository it cannot read, as with a corrupt index; any other exit of git is a call Lawcheck got wrong.
export function damagedRepository(error: GitFailed): ErrorItem | null {
  if (error.status !== GIT_FATAL) return null;
  const printed = error.printed === '' ? 'git ended with its fatal exit' : error.printed;
  return { code: 'no-git', file: null, line: null, message: `git cannot read this repository: ${printed}`, next: 'repair the repository, so that git status works here, then run lawcheck check' };
}

export async function stopped<T>(body: () => Promise<T> | T): Promise<T | { errors: ErrorItem[]; calls?: number }> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof Stop) return error.calls === 0 ? { errors: error.errors } : { errors: error.errors, calls: error.calls };
    if (error instanceof Unwritable) return { errors: [{ code: 'file-unwritable', file: error.path, line: null, message: `cannot be written (${error.cause})`, ...(error.next === null ? {} : { next: error.next }) }] };
    if (error instanceof VerdictsUnreadable) {
      const next = error.cause.startsWith('it holds more') ? FULL_NEXT : undefined;
      return { errors: [{ code: 'file-unreadable', file: VERDICTS, line: null, message: `the file cannot be read (${error.cause})`, ...(next === undefined ? {} : { next }) }] };
    }
    if (error instanceof NoGit) return { errors: [{ code: 'no-git', file: null, line: null, message: error.message }] };
    if (error instanceof GitFailed) {
      const damaged = damagedRepository(error);
      if (damaged === null) throw new Internal(error.message);
      return { errors: [damaged] };
    }
    throw error;
  }
}

export function isPattern(word: string): boolean {
  return /[*?{]/.test(word);
}

export function listedFile(root: string, cwd: string, word: string, files: string[]): boolean {
  try {
    return files.includes(fromCwd(root, cwd, word));
  } catch {
    return false;
  }
}

export function isDirectory(path: string | Buffer): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function selectTargets(root: string, cwd: string, targets: string[], files: string[], binary: (path: string) => boolean, lenient = false, listed: Set<string> = new Set()): string[] {
  const chosen = new Set<string>();
  const here = repoPath(root, realpathSync(resolve(cwd)));
  class None extends Error {}
  const none = (word: string, why: string) => (lenient ? new None() : usage(why === 'matches no file' ? `the target '${word}' matches no file` : `the target '${word}' selects no file: ${why}`));
  for (const word of targets) {
    try {
      select(word);
    } catch (error) {
      if (!(error instanceof None)) throw error;
    }
  }
  return [...chosen].sort(comparePaths);

  function select(word: string): void {
    if (isPattern(word) && !listedFile(root, cwd, word, files)) {
      const problem = patternProblem(word);
      if (problem !== null) throw usage(`the pattern '${word}' ${problem}`);
      const matches = compileList([here === '' ? word : `${here}/${word}`]);
      const hits = files.filter((file) => matches(file) && !binary(file));
      if (hits.length === 0) throw none(word, 'matches no file');
      hits.forEach((file) => chosen.add(file));
      return;
    }
    const path = fromCwd(root, cwd, word);
    if (files.includes(path)) {
      if (binary(path)) throw none(word, 'it is binary');
      chosen.add(path);
      return;
    }
    if (path === '.' || isDirectory(onDisk(root, path))) {
      const hits = files.filter((file) => (path === '.' || file.startsWith(`${path}/`)) && !binary(file));
      if (hits.length === 0) throw none(word, 'matches no file');
      hits.forEach((file) => chosen.add(file));
      return;
    }
    const nested = repositoryHolding(root, path, listed);
    throw none(word, nested === null ? 'git ignores it or it does not exist' : nestedReason(nested));
  }
}

export function bytesOf(read: Read, path: string): Uint8Array {
  try {
    return read(path);
  } catch (error) {
    throw new Stop([readError(path, error)]);
  }
}
