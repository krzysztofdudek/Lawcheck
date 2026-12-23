import assert from 'node:assert/strict';
import { test } from 'node:test';
import { git, lawcheck, withSample, write } from './helpers.ts';

const CONFIG = '.lawcheck/config.yaml';
const CORRECT = 'ask the user to correct base in .lawcheck/config.yaml; for this run alone, pass --base with a branch that exists here';

async function baseLine(repo: string, args: string[] = [], env: NodeJS.ProcessEnv = {}): Promise<string> {
  const run = await lawcheck(repo, ['doctor', ...args], env);
  return run.stdout.split('\n').find((line) => / {2}base {2}/.test(line))!;
}

const nextOf = (stdout: string): string => stdout.split('\n').find((line) => line.startsWith('next: '))!.slice('next: '.length);

function sets(repo: string, base: string): void {
  write(repo, CONFIG, `base: ${base}\n`);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'config');
}

// No branch is named head: where the file system tells no case apart, git would keep origin/head and origin/HEAD in one file.
function places(s: string): void {
  sets(s, 'kept');
  for (const branch of ['given', 'named', 'kept', 'origin/ci', 'origin/trunk']) git(s, 'update-ref', branch.startsWith('origin/') ? `refs/remotes/${branch}` : `refs/heads/${branch}`, 'HEAD');
  git(s, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
}

const SERVICE = { GITLAB_CI: 'true', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'ci' };

test('test 1870: --base stands before LAWCHECK_BASE, and LAWCHECK_BASE before the variable of the CI service', async () => {
  await withSample(async (s) => {
    places(s);
    const every = { ...SERVICE, LAWCHECK_BASE: 'named' };
    assert.equal(await baseLine(s, ['--base', 'given'], every), 'ok  base  given, from --base; the change holds 0 files');
    assert.equal(await baseLine(s, [], every), 'ok  base  named, from LAWCHECK_BASE; the change holds 0 files');
  });
});

test('test 1878: the variable of the CI service stands before base in the config, and base in the config before origin/HEAD', async () => {
  await withSample(async (s) => {
    places(s);
    assert.equal(await baseLine(s, [], SERVICE), 'ok  base  origin/ci, from CI_MERGE_REQUEST_TARGET_BRANCH_NAME; the change holds 0 files');
    assert.equal(await baseLine(s), 'ok  base  kept, from base in .lawcheck/config.yaml; the change holds 0 files');
    write(s, CONFIG, '');
    assert.equal(await baseLine(s), 'ok  base  origin/trunk, from origin/HEAD; the change holds 1 file');
  });
});

test('test 1871: a check judges the change against base in the config, and --law-from takes base from its commit', async () => {
  await withSample(async (s) => {
    sets(s, 'work~0');
    write(s, 'src/core/tax.ts', 'console.log(1);\n');
    const run = await lawcheck(s, ['check']);
    assert.match(run.stdout, /\(against work~0\)/);
    git(s, 'commit', '-q', '-am', 'change');
    write(s, CONFIG, 'base: nowhere\n');
    const judged = await lawcheck(s, ['check', '--law-from', 'HEAD~1']);
    assert.match(judged.stdout, /\(against work~0\)/);
  });
});

test('test 1872: a base in the config that is no branch, tag or commit is config-invalid, and config.local.yaml takes none', async () => {
  await withSample(async (s) => {
    const refusals: [string, string, string][] = [
      [CONFIG, "base: ''", 'base takes a branch, a tag or a commit, not the string ""'],
      [CONFIG, 'base: -n', 'base takes a branch, a tag or a commit, not the string "-n"'],
      [CONFIG, 'base: 5', 'base takes a branch, a tag or a commit, not 5; write a name of digits in quotes'],
      [CONFIG, 'base: "a\\0b"', 'base takes a branch, a tag or a commit, not the string "a\\u0000b"'],
      ['.lawcheck/config.local.yaml', 'base: main', 'base is not read from .lawcheck/config.local.yaml; one machine sets LAWCHECK_BASE'],
    ];
    for (const [file, text, message] of refusals) {
      write(s, file, `${text}\n`);
      const run = await lawcheck(s, ['check']);
      assert.equal(run.code, 2);
      assert.ok(run.stdout.includes(`${file}:1  error[config-invalid]  ${message}\n`), run.stdout);
      assert.ok(run.stdout.includes('  why:  a misspelled setting changes what a run does without a word\n'), run.stdout);
      write(s, file, '');
    }
  });
});

test('test 1873: a base in the config that names no commit here, or shares no history with HEAD, is base-unreachable and sends the reader to the setting', async () => {
  await withSample(async (s) => {
    write(s, CONFIG, 'base: origin/develop\n');
    const run = await lawcheck(s, ['check']);
    assert.equal(run.code, 2);
    assert.ok(run.stdout.includes("error[base-unreachable]  the base 'origin/develop', which base in .lawcheck/config.yaml names, names no commit here\n"), run.stdout);
    assert.equal(nextOf(run.stdout), CORRECT);
    for (const written of ['^main', 'main..work', 'main...work', 'HEAD^@']) {
      write(s, CONFIG, `base: '${written}'\n`);
      const range = await lawcheck(s, ['check']);
      assert.ok(range.stdout.includes(`error[base-unreachable]  the base '${written}', which base in .lawcheck/config.yaml names, names no commit here\n`), range.stdout);
      const flag = await lawcheck(s, ['check', '--base', written]);
      assert.ok(flag.stdout.includes(`error[base-unreachable]  the base '${written}' names no commit here\n`), flag.stdout);
    }
    git(s, 'checkout', '-q', '--orphan', 'apart');
    git(s, 'commit', '-q', '-m', 'apart');
    write(s, CONFIG, 'base: main\n');
    const apart = await lawcheck(s, ['check']);
    assert.ok(apart.stdout.includes("error[base-unreachable]  the base 'main', which base in .lawcheck/config.yaml names, shares no history with HEAD\n"), apart.stdout);
    assert.equal(nextOf(apart.stdout), 'pass --base with a branch that shares history with HEAD, or ask the user to correct base in .lawcheck/config.yaml');
  });
});

test('test 1874: origin/HEAD that leads nowhere is mended with git remote set-head, then a check', async () => {
  await withSample(async (s) => {
    git(s, 'remote', 'add', 'origin', s);
    git(s, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/gone');
    const run = await lawcheck(s, ['check']);
    assert.equal(nextOf(run.stdout), 'run git remote set-head origin --auto, which points origin/HEAD at the main branch of the remote, then run lawcheck check');
  });
});

test('test 1875: with no base at all, a CI job is sent to --base, and doctor names the five places', async () => {
  await withSample(async (s) => {
    const run = await lawcheck(s, ['check'], { CI: 'true' });
    assert.ok(run.stdout.includes('no variable of the CI service for a pull request or push, no base in .lawcheck/config.yaml, and no origin/HEAD, '), run.stdout);
    assert.match(nextOf(run.stdout), /^pass --base origin\/<the branch the change goes into>, with the history fetched \(.+\); only a job that is to judge the whole code runs lawcheck check --full$/);
    assert.equal(await baseLine(s), 'note  base  no base: no --base, LAWCHECK_BASE, CI variable, base in .lawcheck/config.yaml or origin/HEAD, so a plain check counts every file as changed');
  });
});

test('test 1876: the help of check and of doctor names the five places of the base', async () => {
  await withSample(async (s) => {
    for (const command of ['check', 'doctor']) {
      const run = await lawcheck(s, [command, '--help']);
      const line = run.stdout.split('\n').find((text) => text.startsWith('  --base '))!;
      assert.match(line, /the base of the change; else LAWCHECK_BASE, else a CI variable, else base in \.lawcheck\/config\.yaml, else origin\/HEAD$/);
    }
  });
});

test('test 1877: doctor over a config that cannot be read does not name a base that the config could have set', async () => {
  await withSample(async (s) => {
    write(s, CONFIG, 'base: [\n');
    assert.equal(await baseLine(s), 'skip  base  needs config');
    git(s, 'remote', 'add', 'origin', s);
    git(s, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/gone');
    assert.equal(await baseLine(s), 'skip  base  needs config');
    assert.equal(await baseLine(s, ['--base', 'main']), 'ok  base  main, from --base; the change holds 1 file');
  });
});
