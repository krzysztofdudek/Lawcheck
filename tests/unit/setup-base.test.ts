import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { theChange as changeWith } from '../../dist/steps/opening/change.js';
import { CI_VARIABLES, inCI } from '../../dist/steps/opening/ci.js';
import { Stop } from '../../dist/core/report/errors.js';
import { GIT_ENV, git, inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { tools } from '../../dist/thread.js';

const { git: toolGit } = tools;

const theChange = (root: string, files: string[], option: string | null, { env, full }: { env: Record<string, string | undefined>; full?: boolean }) => changeWith(toolGit, { root, files, option, env, full });

test('R-43: the CI services Lawcheck knows are the ones that set a variable, and CI itself says no with any word of no', () => {
  assert.deepEqual(CI_VARIABLES, ['GITHUB_ACTIONS', 'GITLAB_CI', 'TF_BUILD', 'JENKINS_URL', 'BUILDKITE', 'CIRCLECI', 'TRAVIS', 'BITBUCKET_BUILD_NUMBER', 'TEAMCITY_VERSION', 'APPVEYOR', 'DRONE', 'CODEBUILD_BUILD_ID', 'BUILD_ID', 'WOODPECKER']);
  assert.equal(inCI({}), false);
  for (const name of CI_VARIABLES) {
    assert.equal(inCI({ [name]: '1' }), true, name);
    assert.equal(inCI({ [name]: 'true' }), true, name);
    for (const off of ['', '0', 'false', 'no', 'off', ' FALSE ', '\tOff\n']) assert.equal(inCI({ [name]: off }), false, `${name}=${JSON.stringify(off)}`);
  }
  for (const on of ['1', 'true', 'yes', 'on', 'anything', ' x ']) assert.equal(inCI({ CI: on }), true, `CI=${on}`);
  for (const off of ['', '0', 'false', 'no', 'off', ' FALSE ', '\tOff\n', ' off']) assert.equal(inCI({ CI: off }), false, `CI=${JSON.stringify(off)}`);
  assert.equal(inCI({ CI: 'false', GITHUB_ACTIONS: 'true' }), false);
  assert.equal(inCI({ CI: '1', GITHUB_ACTIONS: 'false' }), true);
  assert.equal(inCI({ GITHUB_ACTIONS: 'false', JENKINS_URL: 'http://j' }), true);
});

test('R-43: the base of a change comes from --base, then LAWCHECK_BASE, then the variable of the CI service, then origin/HEAD, and each says where it came from', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { 'a.ts': 'a\n' });
    const sha = git(repo, 'rev-parse', 'HEAD').trim();
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'update-ref', 'refs/remotes/origin/dev', 'HEAD');
    write(repo, 'b.ts', 'b\n');
    const files = ['README.md', 'a.ts', 'b.ts'];
    const change = (option: string | null, env: NodeJS.ProcessEnv, full = false) => {
      const { base, from, changed } = theChange(repo, files, option, { env, full });
      return { base, from, changed: [...changed] };
    };
    assert.deepEqual(change('main', {}), { base: 'main', from: '--base', changed: ['b.ts'] });
    assert.deepEqual(change('main', { LAWCHECK_BASE: 'origin/dev', GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'dev' }), { base: 'main', from: '--base', changed: ['b.ts'] });
    assert.deepEqual(change(null, { LAWCHECK_BASE: 'origin/dev', GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'main' }), { base: 'origin/dev', from: 'LAWCHECK_BASE', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'main' }), { base: 'origin/main', from: 'GITHUB_BASE_REF', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'refs/heads/dev' }), { base: 'origin/dev', from: 'GITHUB_BASE_REF', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: ' dev ' }), { base: 'origin/dev', from: 'GITHUB_BASE_REF', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITLAB_CI: 'true', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'dev', CI_COMMIT_BEFORE_SHA: sha }), { base: 'origin/dev', from: 'CI_MERGE_REQUEST_TARGET_BRANCH_NAME', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITLAB_CI: 'true', CI_COMMIT_BEFORE_SHA: sha }), { base: sha, from: 'CI_COMMIT_BEFORE_SHA', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITLAB_CI: 'true', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '', CI_COMMIT_BEFORE_SHA: sha }), { base: sha, from: 'CI_COMMIT_BEFORE_SHA', changed: ['b.ts'] });
    assert.deepEqual(change(null, { TF_BUILD: 'True', SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/main' }), { base: 'origin/main', from: 'SYSTEM_PULLREQUEST_TARGETBRANCH', changed: ['b.ts'] });
    assert.deepEqual(change(null, { LAWCHECK_BASE: '', GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'dev' }), { base: 'origin/dev', from: 'GITHUB_BASE_REF', changed: ['b.ts'] });
    for (const skipped of [
      { GITHUB_ACTIONS: 'false', GITHUB_BASE_REF: 'dev' },
      { GITHUB_ACTIONS: ' false', GITHUB_BASE_REF: 'dev' },
      { GITHUB_ACTIONS: '', GITHUB_BASE_REF: 'dev' },
      { CI: 'false', GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'dev' },
      { CI: ' off ', GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'dev' },
      { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: '' },
      { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: '  ' },
      { GITLAB_CI: 'true', CI_COMMIT_BEFORE_SHA: '0000000000000000000000000000000000000000' },
      { GITLAB_CI: 'true', CI_COMMIT_BEFORE_SHA: '0' },
      { GITHUB_ACTIONS: 'true', GITLAB_CI: 'true', GITLAB_BASE: 'dev' },
      { GITLAB_CI: 'true', GITHUB_BASE_REF: 'dev' },
      { TF_BUILD: 'true', GITHUB_BASE_REF: 'dev' },
    ]) {
      assert.deepEqual(change(null, skipped, true), { base: null, from: null, changed: files }, JSON.stringify(skipped));
    }
    git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/dev');
    assert.deepEqual(change(null, {}), { base: 'origin/dev', from: 'origin/HEAD', changed: ['b.ts'] });
    assert.deepEqual(change(null, { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'main' }), { base: 'origin/main', from: 'GITHUB_BASE_REF', changed: ['b.ts'] });
    assert.deepEqual(change('main', {}), { base: 'main', from: '--base', changed: ['b.ts'] });
  });
});

test('R-43: with no base at all, a plain check counts every file, and in a CI job it refuses to, unless it was asked for every file', async () => {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { 'a.ts': 'a\n' });
    const files = ['README.md', 'a.ts'];
    const plain = theChange(repo, files, null, { env: {} });
    assert.deepEqual([plain.base, plain.from, [...plain.changed]], [null, null, files]);
    const full = theChange(repo, files, null, { env: { CI: 'true' }, full: true });
    assert.deepEqual([full.base, full.from, [...full.changed]], [null, null, files]);
    const off = theChange(repo, files, null, { env: { CI: 'false', GITHUB_ACTIONS: 'true' } });
    assert.deepEqual([off.base, off.from], [null, null]);
    for (const env of [{ CI: 'true' }, { GITLAB_CI: '1' }]) {
      assert.throws(() => theChange(repo, files, null, { env }), (error: unknown) => {
        assert.ok(error instanceof Stop);
        assert.deepEqual(error.errors, [{
          code: 'base-unreachable',
          file: null,
          line: null,
          message: 'no base in this CI job: no --base, no LAWCHECK_BASE, no variable of the CI service for a pull request or push, no base in .lawcheck/config.yaml, and no origin/HEAD, and a check of the change without one would count every file as changed',
          next: 'pass --base origin/<the branch the change goes into>, with the history fetched (fetch-depth: 0 in actions/checkout, GIT_DEPTH: 0 in GitLab CI, fetchDepth: 0 in Azure Pipelines); only a job that is to judge the whole code runs lawcheck check --full',
        }]);
        return true;
      });
    }
  });
});

const FETCH_ALL = '(fetch-depth: 0 in actions/checkout, GIT_DEPTH: 0 in GitLab CI, fetchDepth: 0 in Azure Pipelines)';

const unreachable = (root: string, option: string | null, env: NodeJS.ProcessEnv = {}) => {
  try {
    theChange(root, ['a.ts'], option, { env });
  } catch (error) {
    assert.ok(error instanceof Stop);
    return error.errors;
  }
  assert.fail(`the base ${option} was reachable`);
};

const one = (message: string, next?: string, command?: string) => [{ code: 'base-unreachable', file: null, line: null, message, ...(next === undefined ? {} : { next }), ...(command === undefined ? {} : { command }) }];

test('R-43: a base that cannot be reached is base-unreachable, with what is wrong with it, where it came from and the fetch that would fix it', async () => {
  await inTemp(async (dir) => {
    const empty = join(dir, 'empty');
    execFileSync('git', ['init', '-q', '-b', 'main', empty], { env: GIT_ENV });
    assert.deepEqual(unreachable(empty, 'x'), one("the repository has no commit yet, so the base 'x' cannot be reached"));
    const repo = newRepository(join(dir, 'r'), { 'a.ts': 'a\n' });
    const zeros = "is git's commit of zeros, which a push of a new branch names as the commit before it";
    const fromZeros = 'pass --base with the branch the new one was made from, such as origin/main, then run lawcheck check';
    assert.deepEqual(unreachable(repo, '0'.repeat(40)), one(`the base '${'0'.repeat(40)}' ${zeros}`, fromZeros));
    assert.deepEqual(unreachable(repo, '0'.repeat(64)), one(`the base '${'0'.repeat(64)}' ${zeros}`, fromZeros));
    assert.deepEqual(unreachable(repo, '0'.repeat(41)), one(`the base '${'0'.repeat(41)}' names no commit here`));
    assert.deepEqual(unreachable(repo, 'origin/'), one("the base 'origin/' names no commit here: the branch name after the last / is empty, as when the variable that should hold it is empty", 'pass --base with a branch or a commit that exists here'));
    assert.deepEqual(unreachable(repo, 'nope'), one("the base 'nope' names no commit here"));
    assert.deepEqual(unreachable(repo, null, { LAWCHECK_BASE: 'nope' }), one("the base 'nope' names no commit here"));
    git(repo, 'remote', 'add', 'origin', 'https://example.invalid/x.git');
    assert.deepEqual(unreachable(repo, 'origin/feature'), one("the base 'origin/feature' names no commit here"));
    git(repo, 'config', '--replace-all', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main');
    assert.deepEqual(
      unreachable(repo, 'origin/feature'),
      one("the base 'origin/feature' names no commit here; this clone did not fetch that branch", `fetch the branch: git fetch origin +refs/heads/feature:refs/remotes/origin/feature ${FETCH_ALL}, then run lawcheck check`, 'git fetch origin +refs/heads/feature:refs/remotes/origin/feature'),
    );
    assert.deepEqual(unreachable(repo, 'origin/fe ature'), one("the base 'origin/fe ature' names no commit here"));
    assert.deepEqual(unreachable(repo, 'originx/feature'), one("the base 'originx/feature' names no commit here"));
    assert.deepEqual(unreachable(repo, 'feature-branch'), one("the base 'feature-branch' names no commit here"));
    assert.deepEqual(
      unreachable(repo, 'origin/x'),
      one("the base 'origin/x' names no commit here; this clone did not fetch that branch", `fetch the branch: git fetch origin +refs/heads/x:refs/remotes/origin/x ${FETCH_ALL}, then run lawcheck check`, 'git fetch origin +refs/heads/x:refs/remotes/origin/x'),
    );
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/gone');
    assert.deepEqual(
      unreachable(repo, null),
      one("the base 'origin/gone', which origin/HEAD names, names no commit here; this clone did not fetch that branch", `fetch the branch: git fetch origin +refs/heads/gone:refs/remotes/origin/gone ${FETCH_ALL}, then run lawcheck check`, 'git fetch origin +refs/heads/gone:refs/remotes/origin/gone'),
    );
    assert.deepEqual(
      unreachable(repo, null, { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'gone2' }),
      one("the base 'origin/gone2', which GITHUB_BASE_REF names, names no commit here; this clone did not fetch that branch", `fetch the branch: git fetch origin +refs/heads/gone2:refs/remotes/origin/gone2 ${FETCH_ALL}, then run lawcheck check`, 'git fetch origin +refs/heads/gone2:refs/remotes/origin/gone2'),
    );
    assert.deepEqual(unreachable(repo, null, { GITLAB_CI: 'true', CI_COMMIT_BEFORE_SHA: 'abcdef1' }), one("the base 'abcdef1', which CI_COMMIT_BEFORE_SHA names, names no commit here"));
    git(repo, 'config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
    assert.deepEqual(
      unreachable(repo, null),
      one("the base 'origin/gone', which origin/HEAD names, names no commit here", 'run git remote set-head origin --auto, which points origin/HEAD at the main branch of the remote, then run lawcheck check', 'git remote set-head origin --auto'),
    );
    git(repo, 'symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
    git(repo, 'checkout', '-q', '--orphan', 'orph');
    write(repo, 'o.txt', 'o\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'o');
    git(repo, 'checkout', '-q', 'main');
    assert.deepEqual(unreachable(repo, 'orph'), one("the base 'orph' shares no history with HEAD"));
    git(repo, 'update-ref', 'refs/remotes/origin/orph', 'orph');
    git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/orph');
    assert.deepEqual(
      unreachable(repo, null),
      one("the base 'origin/orph', which origin/HEAD names, shares no history with HEAD", 'run git remote set-head origin --auto, which points origin/HEAD at the main branch of the remote, then run lawcheck check', 'git remote set-head origin --auto'),
    );
    assert.deepEqual(unreachable(repo, null, { GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'orph' }), one("the base 'origin/orph', which GITHUB_BASE_REF names, shares no history with HEAD"));
  });
});

test('R-43: in a shallow clone an unreachable base is named as such, with the fetch of the whole history', async () => {
  await inTemp(async (dir) => {
    const source = newRepository(join(dir, 'source'), { 'a.ts': 'a\n' });
    write(source, 'b.ts', 'b\n');
    git(source, 'add', '-A');
    git(source, 'commit', '-q', '-m', 'b');
    const clone = join(dir, 'clone');
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${source}`, clone], { env: GIT_ENV });
    const unreachable = (option: string) => {
      try {
        theChange(clone, ['a.ts'], option, { env: {} });
      } catch (error) {
        assert.ok(error instanceof Stop);
        return error.errors;
      }
      return assert.fail(`the base ${option} was reachable`);
    };
    const one = (message: string, next?: string, command?: string) => [{ code: 'base-unreachable', file: null, line: null, message, ...(next === undefined ? {} : { next }), ...(command === undefined ? {} : { command }) }];
    assert.deepEqual(
      unreachable('origin/feature'),
      one("the base 'origin/feature' names no commit here, and this clone is shallow", `fetch the history: git fetch --unshallow origin +refs/heads/feature:refs/remotes/origin/feature ${FETCH_ALL}, then run lawcheck check`, 'git fetch --unshallow origin +refs/heads/feature:refs/remotes/origin/feature'),
    );
    assert.deepEqual(unreachable('feature'), one("the base 'feature' names no commit here, and this clone is shallow", `fetch the history: git fetch --unshallow ${FETCH_ALL}, then run lawcheck check`, 'git fetch --unshallow'));
    assert.deepEqual(unreachable('origin/'), one("the base 'origin/' names no commit here: the branch name after the last / is empty, as when the variable that should hold it is empty", 'pass --base with a branch or a commit that exists here'));
    git(clone, 'checkout', '-q', '--orphan', 'orph');
    write(clone, 'o.txt', 'o\n');
    git(clone, 'add', '-A');
    git(clone, 'commit', '-q', '-m', 'o');
    git(clone, 'checkout', '-q', 'main');
    assert.deepEqual(unreachable('orph'), one("the base 'orph' shares no history with HEAD in this clone, which is shallow", `fetch the history: git fetch --unshallow ${FETCH_ALL}, then run lawcheck check`, 'git fetch --unshallow'));
  });
});
