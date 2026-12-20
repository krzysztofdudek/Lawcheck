import { changedPaths } from '../../adapters/git/change.js';
import type { Git } from '../../adapters/git/git.js';
import { fetchCommand } from '../../adapters/git/next-steps.js';
import { defaultBase, fetchesEveryBranch, hasHead, isShallow, mergeBase, remoteNames, resolveCommit } from '../../adapters/git/questions.js';
import { errorItem, Stop } from '../../core/report/errors.js';
import { thenCheck } from '../../core/report/next-steps.js';
import { ciBase, inCI } from './ci.js';
import type { CiBaseVariable, Environment } from './ci.js';

export type BaseSource = '--base' | 'LAWCHECK_BASE' | 'origin/HEAD' | CiBaseVariable;

export interface Change {
  base: string | null;
  from: BaseSource | null;
  changed: Set<string>;
}

export interface ChangeAsked {
  root: string;
  files: string[];
  option: string | null;
  env: Environment;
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

function unreachable(message: string, fix: Fix = {}): Stop {
  return new Stop([errorItem('base-unreachable', message, fix)]);
}

function chosenBase(git: Git, { root, option, env }: ChangeAsked): Base | null {
  if (option !== null) return { base: option, from: '--base' };
  if (env.LAWCHECK_BASE) return { base: env.LAWCHECK_BASE, from: 'LAWCHECK_BASE' };
  const given = ciBase(env);
  if (given !== null) return given;
  const base = defaultBase(git, root);
  return base === null ? null : { base, from: 'origin/HEAD' };
}

function shownBase({ base, from }: Base): string {
  if (from === 'origin/HEAD') return `the base '${base}', which origin/HEAD names,`;
  return from === '--base' || from === 'LAWCHECK_BASE' ? `the base '${base}'` : `the base '${base}', which ${from} names,`;
}

function fixOfHead({ from }: Base): Fix {
  if (from !== 'origin/HEAD') return {};
  return { next: `pass --base with a branch or a commit that exists here, or point origin/HEAD at one with ${SET_HEAD}`, command: SET_HEAD };
}

function fetchOf(git: Git, root: string, base: string, shallow: boolean): string | null {
  const remote = remoteNames(git, root).find((name) => base.startsWith(`${name}/`) && base.length > name.length + 1);
  if (remote === undefined || (!shallow && fetchesEveryBranch(git, root, remote))) return null;
  return fetchCommand(git, root, { remote, branch: base.slice(remote.length + 1), shallow });
}

function historyFix(git: Git, root: string, base: string): Fix {
  const command = fetchOf(git, root, base, true) ?? 'git fetch --unshallow';
  return { next: thenCheck(`fetch the history: ${command} (${FETCH_ALL})`), command };
}

function noCommit(git: Git, root: string, named: Base): Stop {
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
  if (isShallow(git, root)) return unreachable(`${message}, and this clone is shallow`, historyFix(git, root, base));
  const fetch = fetchOf(git, root, base, false);
  if (fetch === null) return unreachable(message, fixOfHead(named));
  return unreachable(`${message}; this clone did not fetch that branch`, { next: thenCheck(`fetch the branch: ${fetch} (${FETCH_ALL})`), command: fetch });
}

function forkWith(git: Git, root: string, named: Base): string {
  const commit = resolveCommit(git, root, named.base);
  if (commit === null) throw noCommit(git, root, named);
  const fork = mergeBase(git, root, commit);
  if (fork !== null) return fork;
  const message = `${shownBase(named)} shares no history with HEAD`;
  if (isShallow(git, root)) throw unreachable(`${message} in this clone, which is shallow`, historyFix(git, root, named.base));
  throw unreachable(message, fixOfHead(named));
}

export function theChange(git: Git, asked: ChangeAsked): Change {
  const { root, files, env, full = false } = asked;
  const head = hasHead(git, root);
  const named = chosenBase(git, asked);
  if (named === null) {
    if (!full && inCI(env)) {
      throw unreachable(
        'no base in this CI job: no --base, no LAWCHECK_BASE, no variable of the CI service for a pull request or push, and no origin/HEAD, and a check of the change without one would count every file as changed',
        { next: `pass --base origin/<the branch the change goes into> or set LAWCHECK_BASE, with the history fetched (${FETCH_ALL}); or judge every file with lawcheck check --full` },
      );
    }
    return { base: null, from: null, changed: new Set(files) };
  }
  if (!head) throw unreachable(`the repository has no commit yet, so the base '${named.base}' cannot be reached`);
  const fork = forkWith(git, root, named);
  const known = new Set(files);
  return { ...named, changed: new Set(changedPaths(git, root, fork).filter((path) => known.has(path))) };
}
