import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { append, CLI, git, inTemp, lawcheck, newRepository, NO_CONSOLE, read, ROOT, write } from './helpers.ts';
import { withPath, LAW, BREACH, PRE_COMMIT, shim, repository, commit, guard, switchOn, head } from './guard-shared.ts';

const CI_PAGE = readFileSync(join(ROOT, 'docs', 'ci.md'), 'utf8');

function example(name: string): string {
  const found = new RegExp(`<!-- example: ${name} -->\\n\`\`\`\\w*\\n([\\s\\S]*?)\`\`\``).exec(CI_PAGE);
  return found![1]!;
}

const WORKFLOW = '.github/workflows/lawcheck.yml';

async function workflowOf(dir: string, law: string, files: Record<string, string>): Promise<string> {
  const repo = repository(dir, files);
  const run = await guard(repo, ['ci', '--law', law, '--on', 'github'], [WORKFLOW, '.github/']);
  assert.equal(run.code, 0, run.stdout);
  return read(repo, WORKFLOW);
}

const NPM = { 'package.json': '{"devDependencies":{"lawcheck":"0.3.0"}}\n' };

test('test 2730: the workflow for both laws is the text of docs/ci.md, and the workflows for one law are that text with the lines the page gives', () =>
  inTemp(async (dir) => {
    const both = example('ci-workflow');
    assert.equal(await workflowOf(join(dir, 'both'), 'both', NPM), both);
    const lines = both.split('\n');
    const from = lines.findIndex((line) => line.trim() === 'npx --no-install lawcheck check --base "$base"');
    const head = lines.slice(0, from);
    for (const law of ['own', 'base']) {
      const chosen = example(`ci-law-${law}`).trimEnd().split('\n').map((line) => `          ${line}`);
      assert.equal(await workflowOf(join(dir, law), law, NPM), [...head, ...chosen, ''].join('\n'), law);
    }
  }));

test('test 2731: the step of the written workflow, run as GitHub runs it for a pull request, fails on a breach of the branch', () =>
  inTemp(async (dir) => {
    const bin = shim(dir, 'npx');
    write(dir, 'bin/npx', `#!/bin/sh\nshift 2\nexec "${process.execPath}" "${CLI}" "$@"\n`);
    const repo = repository(join(dir, 'r'), NPM);
    const wrote = await guard(repo, ['ci', '--law', 'both', '--on', 'github'], [WORKFLOW, '.github/']);
    assert.equal(head(wrote.stdout), 'lawcheck: each pull request now runs lawcheck check, by its own law and by the law of its base');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'ci');
    const clone = join(dir, 'clone');
    git(dir, 'clone', '-q', repo, clone);
    git(clone, 'checkout', '-q', '-b', 'work');
    append(clone, 'src/core/a.ts', BREACH);
    git(clone, 'commit', '-q', '-am', 'breach');
    const workflow = read(clone, WORKFLOW);
    const step = workflow.slice(workflow.indexOf('run: |\n') + 7).split('\n').map((line) => line.slice(10)).join('\n');
    write(dir, 'step.sh', step);
    const run = spawnSync('sh', ['-e', join(dir, 'step.sh')], { cwd: clone, env: { ...withPath(bin), EVENT: 'pull_request', BASE_REF: 'main' }, encoding: 'utf8' });
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.match(run.stdout, /no-console/);
  }));

test('test 2732: the lock picks the install lines, a repository with no dependency installs the version that wrote the file, and a law below the top runs in its folder', () =>
  inTemp(async (dir) => {
    const cases: [string, Record<string, string>, string[]][] = [
      ['pnpm', { ...NPM, 'pnpm-lock.yaml': '\n' }, ['corepack enable', 'pnpm install --frozen-lockfile']],
      ['yarn1', { ...NPM, 'yarn.lock': '\n' }, ['corepack enable', 'yarn install --frozen-lockfile']],
      ['yarn4', { ...NPM, 'yarn.lock': '\n', '.yarnrc.yml': '\n' }, ['corepack enable', 'yarn install --immutable']],
    ];
    for (const [name, files, install] of cases) {
      const text = await workflowOf(join(dir, name), 'own', files);
      assert.deepEqual(text.split('\n').filter((line) => line.startsWith('      - run: ')).map((line) => line.slice(13)), install, name);
    }
    const global = await workflowOf(join(dir, 'global'), 'own', {});
    assert.match(global, /\n {6}- run: npm install --global lawcheck@\d+\.\d+\.\d+\n/);
    assert.match(global, /\n {10}lawcheck check --base "\$base"\n/);
    const repo = newRepository(join(dir, 'below'), { 'app/.lawcheck/law.yaml': LAW, 'app/.lawcheck/rules/no-console.mjs': NO_CONSOLE, 'app/package.json': NPM['package.json'] });
    await guard(join(repo, 'app'), ['ci', '--law', 'own', '--on', 'github'], [WORKFLOW, '.github/']);
    const below = read(repo, WORKFLOW);
    assert.match(below, /\n {6}- run: npm install\n {8}working-directory: app\n/);
    assert.match(below, /\n {6}- name: Check the change\n {8}working-directory: app\n/);
  }));

test('test 2733: a lawcheck.yml that runs no check is left as it is, and so is a folder that is a link', () =>
  inTemp(async (dir) => {
    const repo = repository(join(dir, 'a'), { [WORKFLOW]: 'jobs: {}\n' });
    const run = await guard(repo, ['ci', '--law', 'own', '--on', 'github']);
    assert.equal(run.code, 2);
    assert.match(run.stdout, /error\[hook-in-the-way\]  \.github\/workflows\/lawcheck\.yml is there and does not run lawcheck check here/);
    assert.equal(read(repo, WORKFLOW), 'jobs: {}\n');
    const linked = repository(join(dir, 'b'));
    mkdirSync(join(dir, 'elsewhere'));
    symlinkSync(join(dir, 'elsewhere'), join(linked, '.github'), 'junction');
    const through = await guard(linked, ['ci', '--law', 'own', '--on', 'github']);
    assert.equal(through.code, 2);
    assert.match(through.stdout, /\.github is a symbolic link/);
    assert.equal(existsSync(join(dir, 'elsewhere', 'workflows')), false);
  }));

test('test 2734: GitLab and Azure get the job printed and nothing written, and the service is taken from the files, then from the host of origin', () =>
  inTemp(async (dir) => {
    const gitlab = repository(join(dir, 'gl'), { '.gitlab-ci.yml': 'stages: []\n' });
    const run = await guard(gitlab, ['ci', '--law', 'both']);
    assert.equal(run.code, 0);
    assert.equal(head(run.stdout), 'lawcheck: wrote nothing; add this job to .gitlab-ci.yml');
    assert.match(run.stdout, /\n {4}- \|\n {6}base="origin\/\$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"\n/);
    assert.equal(git(gitlab, 'status', '--porcelain'), '');
    const azure = repository(join(dir, 'az'));
    git(azure, 'remote', 'add', 'origin', 'https://dev.azure.com/org/project/_git/repo');
    const printed = await guard(azure, ['ci', '--law', 'base']);
    assert.equal(head(printed.stdout), 'lawcheck: wrote nothing; add this job to azure-pipelines.yml');
    assert.match(printed.stdout, /--law-from "\$base"/);
    const none = repository(join(dir, 'none'));
    const unknown = await guard(none, ['ci', '--law', 'own']);
    assert.match(unknown.stdout, /cannot tell which service runs your jobs; pass --on github, gitlab or azure/);
    assert.equal((await guard(none, ['ci', '--law', 'own', '--on', 'gitlab'])).code, 0);
  }));

test('test 2740: the doctor row is a note with nothing, ok with a hook and a job, skipped with no types, and init says nothing runs the check', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    const row = async (cwd: string): Promise<string> => /^(ok|note|skip) +guard  .*(?:\n  next: .*)?$/m.exec((await lawcheck(cwd, ['doctor'])).stdout)![0];
    assert.equal(await row(repo), 'note  guard  nothing runs lawcheck check by itself, so a breach shows only when somebody runs it\n  next: ask the user, then run lawcheck guard');
    await switchOn(repo);
    await guard(repo, ['ci', '--law', 'both', '--on', 'github'], [WORKFLOW, '.github/']);
    assert.equal(await row(repo), `ok    guard  lawcheck check runs before each commit (${PRE_COMMIT}) and in CI (${WORKFLOW})`.replace('ok    ', 'ok  '));
    const empty = join(dir, 'empty');
    mkdirSync(empty);
    git(empty, 'init', '-q');
    const init = await lawcheck(empty, ['init']);
    assert.match(init.stdout, /\nNothing runs lawcheck check by itself yet: once the law has types, run lawcheck guard\.\nnext: /);
    assert.equal(await row(empty), 'skip  guard  the law has no types yet');
  }));
