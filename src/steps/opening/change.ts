import type { GitDoor } from '../../core/doors/git.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { CONFIG } from '../../core/report/paths.js';
import { thenCheck } from '../../core/report/next-steps.js';
import { ciBase, inCI } from './ci.js';
import type { CiBaseVariable, Environment } from './ci.js';

const SETTING = `base in ${CONFIG}` as const;

export type BaseSource = '--base' | 'LAWCHECK_BASE' | typeof SETTING | 'origin/HEAD' | CiBaseVariable;

export interface Change {
  base: string | null;
  from: BaseSource | null;
  // The merge base of HEAD and the base, or null with no base.
  fork: string | null;
  changed: Set<string>;
}

export interface ChangeAsked {
  root: string;
  files: string[];
  option: string | null;
  env: Environment;
  // base of config.yaml.
  setting?: string | null;
  full?: boolean;
}

interface Base {
  base: string;
  from: BaseSource;
}

interface Fix {
  next?: string;
  command?: string;
}

const FETCH_ALL = 'fetch-depth: 0 in actions/checkout, GIT_DEPTH: 0 in GitLab CI, fetchDepth: 0 in Azure Pipelines';
const SET_HEAD = 'git remote set-head origin --auto';
const CORRECT_SETTING = `ask the user to correct base in ${CONFIG}; for this run alone, pass --base with a branch that exists here`;

function unreachable(message: string, fix: Fix = {}): Stop {
  return new Stop([errorItem('base-unreachable', message, fix)]);
}

function chosenBase(git: GitDoor, { root, option, env, setting }: ChangeAsked): Base | null {
  if (option !== null) return { base: option, from: '--base' };
  if (env.LAWCHECK_BASE) return { base: env.LAWCHECK_BASE, from: 'LAWCHECK_BASE' };
  const given = ciBase(env);
  if (given !== null) return given;
  if (setting) return { base: setting, from: SETTING };
  const base = git.defaultBase(root);
  return base === null ? null : { base, from: 'origin/HEAD' };
}

function shownBase({ base, from }: Base): string {
  if (from === 'origin/HEAD') return `the base '${base}', which origin/HEAD names,`;
  return from === '--base' || from === 'LAWCHECK_BASE' ? `the base '${base}'` : `the base '${base}', which ${from} names,`;
}

function fixOfHead({ from }: Base): Fix {
  if (from === SETTING) return { next: CORRECT_SETTING };
  if (from !== 'origin/HEAD') return {};
  return { next: thenCheck(`run ${SET_HEAD}, which points origin/HEAD at the main branch of the remote`), command: SET_HEAD };
}

// git remote set-head leaves origin/HEAD as it is here, unless the remote changed its main branch, so it is no way out.
function fixOfNoHistory({ from }: Base): Fix {
  const next = 'pass --base with a branch that shares history with HEAD';
  if (from === SETTING) return { next: `${next}, or ask the user to correct base in ${CONFIG}` };
  return from === 'origin/HEAD' ? { next } : {};
}

function fetchOf(git: GitDoor, root: string, base: string, shallow: boolean): string | null {
  const remote = git.remoteNames(root).find((name) => base.startsWith(`${name}/`) && base.length > name.length + 1);
  if (remote === undefined || (!shallow && git.fetchesEveryBranch(root, remote))) return null;
  return git.fetchCommand(root, { remote, branch: base.slice(remote.length + 1), shallow });
}

function historyFix(git: GitDoor, root: string, base: string): Fix {
  const command = fetchOf(git, root, base, true) ?? 'git fetch --unshallow';
  return { next: thenCheck(`fetch the history: ${command} (${FETCH_ALL})`), command };
}

function noCommit(git: GitDoor, root: string, named: Base): Stop {
  const { base } = named;
  if (/^0{40}(0{24})?$/.test(base)) {
    const next = thenCheck('pass --base with the branch the new one was made from, such as origin/main');
    return unreachable(`the base '${base}' is git's commit of zeros, which a push of a new branch names as the commit before it`, { next });
  }
  if (base.endsWith('/')) {
    const why = 'the branch name after the last / is empty, as when the variable that should hold it is empty';
    return unreachable(`the base '${base}' names no commit here: ${why}`, { next: 'pass --base with a branch or a commit that exists here' });
  }
  const message = `${shownBase(named)} names no commit here`;
  if (git.isShallow(root)) return unreachable(`${message}, and this clone is shallow`, historyFix(git, root, base));
  const fetch = fetchOf(git, root, base, false);
  if (fetch === null) return unreachable(message, fixOfHead(named));
  return unreachable(`${message}; this clone did not fetch that branch`, { next: thenCheck(`fetch the branch: ${fetch} (${FETCH_ALL})`), command: fetch });
}

function forkWith(git: GitDoor, root: string, named: Base): string {
  const commit = git.resolveCommit(root, named.base);
  if (commit === null) throw noCommit(git, root, named);
  const fork = git.mergeBase(root, commit);
  if (fork !== null) return fork;
  const message = `${shownBase(named)} shares no history with HEAD`;
  if (git.isShallow(root)) throw unreachable(`${message} in this clone, which is shallow`, historyFix(git, root, named.base));
  throw unreachable(message, fixOfNoHistory(named));
}

export function theChange(git: GitDoor, asked: ChangeAsked): Change {
  const { root, files, env, full = false } = asked;
  const head = git.hasHead(root);
  const named = chosenBase(git, asked);
  if (named === null) {
    if (!full && inCI(env)) {
      throw unreachable(
        'no base in this CI job: no --base, no LAWCHECK_BASE, no variable of the CI service for a pull request or push, no base in .lawcheck/config.yaml, and no origin/HEAD, and a check of the change without one would count every file as changed',
        { next: `pass --base origin/<the branch the change goes into>, with the history fetched (${FETCH_ALL}); only a job that is to judge the whole code runs lawcheck check --full` },
      );
    }
    return { base: null, from: null, fork: null, changed: new Set(files) };
  }
  if (!head) throw unreachable(`the repository has no commit yet, so the base '${named.base}' cannot be reached`);
  const fork = forkWith(git, root, named);
  const known = new Set(files);
  return { ...named, fork, changed: new Set(git.changedPaths(root, fork).filter((path) => known.has(path))) };
}
