import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { append, CLI, git, GIT_ENV, inTemp, lawcheck, newRepository, NO_CONSOLE, read, ROOT, write } from './helpers.ts';
import type { Run } from './helpers.ts';

const LAW = `lawcheck: 0.1.0

rules:
  no-console:
    why: Only the command layer writes to the terminal.

types:
  library:
    paths: ["src/core/**"]
    rules: [no-console]
`;
const RULES = { '.lawcheck/law.yaml': LAW, '.lawcheck/rules/no-console.mjs': NO_CONSOLE, 'src/core/a.ts': 'export const a = 1;\n' };
const BREACH = 'console.log(a);\n';
const PRE_COMMIT = '.githooks/pre-commit';
const ATTRIBUTES = '.githooks/.gitattributes';
const CONFIG = '.git/config';
const HOOK_FILES = [PRE_COMMIT, ATTRIBUTES, '.githooks/', CONFIG];

// The lawcheck of the PATH of a hook: the built program, as a shim that a runner of global finds.
function shim(dir: string, name = 'lawcheck'): string {
  const bin = join(dir, 'bin');
  write(dir, `bin/${name}`, `#!/bin/sh\nexec "${process.execPath.split('\\').join('/')}" "${CLI.split('\\').join('/')}" "$@"\n`);
  chmodSync(join(bin, name), 0o755);
  return bin;
}

function repository(dir: string, files: Record<string, string> = {}): string {
  return newRepository(dir, { ...RULES, ...files });
}

const withPath = (bin: string): NodeJS.ProcessEnv => ({ ...GIT_ENV, PATH: `${bin}${delimiter}${GIT_ENV.PATH ?? ''}` });

function gitIn(repo: string, bin: string, ...args: string[]): { status: number | null; output: string } {
  const run = spawnSync('git', args, { cwd: repo, env: withPath(bin), encoding: 'utf8' });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

const commit = (repo: string, bin: string): { status: number | null; output: string } => {
  git(repo, 'add', '-A');
  return gitIn(repo, bin, 'commit', '-q', '--allow-empty', '-m', 'change');
};

const guard = (cwd: string, args: string[] = [], writes: (string | RegExp)[] = []): Promise<Run> => lawcheck(cwd, ['guard', ...args], {}, { expect: { writes } });
async function switchOn(cwd: string, place = 'commit'): Promise<Run> {
  const run = await guard(cwd, [place], place === 'commit' ? HOOK_FILES : ['.githooks/pre-push', ATTRIBUTES, '.githooks/', CONFIG]);
  assert.equal(run.code, 0, run.stdout);
  return run;
}

const head = (text: string): string => text.split('\n')[0]!;
const hooksPath = (repo: string): string => spawnSync('git', ['config', '--local', '--get', 'core.hooksPath'], { cwd: repo, env: GIT_ENV, encoding: 'utf8' }).stdout.trim();

test('test 2710: a fresh repository gets .githooks/pre-commit and core.hooksPath, the printed next line adds the hook as executable, and the printed undo takes every one of them away', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    const run = await switchOn(repo);
    assert.equal(run.code, 0, run.stdout);
    assert.equal(run.stdout, [
      'lawcheck: each commit now runs lawcheck check',
      `wrote ${PRE_COMMIT} and ${ATTRIBUTES}, and set git's core.hooksPath to .githooks in this clone`,
      '',
      'Each other clone runs lawcheck guard commit once, because git copies no hook setting.',
      `undo: git config --local --unset core.hooksPath, and delete ${PRE_COMMIT} and ${ATTRIBUTES}`,
      `next: git add ${ATTRIBUTES}, git add --chmod=+x ${PRE_COMMIT}, then commit them`,
      '',
    ].join('\n'));
    assert.equal(hooksPath(repo), '.githooks');
    assert.equal(read(repo, ATTRIBUTES), '* text eol=lf\n');
    assert.ok(!read(repo, PRE_COMMIT).includes('\r'));
    git(repo, 'add', ATTRIBUTES);
    git(repo, 'add', '--chmod=+x', PRE_COMMIT);
    assert.match(git(repo, 'ls-files', '-s', PRE_COMMIT), /^100755 /);
    git(repo, 'reset', '-q');
    git(repo, 'config', '--local', '--unset', 'core.hooksPath');
    rmSync(join(repo, PRE_COMMIT));
    rmSync(join(repo, ATTRIBUTES));
    assert.equal(git(repo, 'status', '--porcelain'), '');
    assert.equal(head((await guard(repo)).stdout), 'lawcheck: nothing runs lawcheck check by itself here');
  }));

test('test 2711: the written hook, run by git, stops a breach before the first commit, without origin/main and with it, and lets a clean change through', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const fresh = join(dir, 'fresh');
    mkdirSync(fresh);
    git(fresh, 'init', '-q', '-b', 'main');
    for (const [path, text] of Object.entries(RULES)) write(fresh, path, text);
    await switchOn(fresh);
    append(fresh, 'src/core/a.ts', BREACH);
    const first = commit(fresh, bin);
    assert.equal(first.status, 1, first.output);
    assert.match(first.output, /no-console/);
    write(fresh, 'src/core/a.ts', 'export const a = 1;\n');
    assert.equal(commit(fresh, bin).status, 0);
    append(fresh, 'src/core/a.ts', BREACH);
    const local = commit(fresh, bin);
    assert.equal(local.status, 1, local.output);
    assert.match(local.output, /against HEAD/);

    const origin = join(dir, 'origin.git');
    git(dir, 'init', '-q', '--bare', origin);
    git(fresh, 'checkout', '-q', '--', '.');
    git(fresh, 'remote', 'add', 'origin', origin);
    git(fresh, 'push', '-q', 'origin', 'main');
    append(fresh, 'src/core/a.ts', BREACH);
    const remote = commit(fresh, bin);
    assert.equal(remote.status, 1, remote.output);
    assert.match(remote.output, /against origin\/main/);
  }));

test('test 2712: a second run writes nothing and says the hook runs already, and a missing Lawcheck fails the commit', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    await switchOn(repo);
    const again = await guard(repo, ['commit']);
    assert.equal(again.stdout, `lawcheck: each commit runs lawcheck check already, by ${PRE_COMMIT}\n`);
    // A PATH with no lawcheck on it, as on a machine that never installed it.
    const path = (GIT_ENV.PATH ?? '').split(delimiter).filter((folder) => !['lawcheck', 'lawcheck.cmd'].some((name) => existsSync(join(folder, name))));
    const run = spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'x'], { cwd: repo, env: { ...GIT_ENV, PATH: path.join(delimiter) }, encoding: 'utf8' });
    assert.notEqual(run.status, 0, run.stderr);
    assert.match(run.stderr, /lawcheck/);
  }));

test('test 2713: the push hook checks a pushed branch and skips a tag and a deletion', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const repo = repository(dir);
    const origin = join(dir, 'origin.git');
    git(dir, 'init', '-q', '--bare', origin);
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main', 'main:gone');
    await switchOn(repo, 'push');
    git(repo, 'tag', 'v1');
    append(repo, 'src/core/a.ts', BREACH);
    git(repo, 'commit', '-q', '--no-verify', '-am', 'breach');
    assert.equal(gitIn(repo, bin, 'push', '-q', 'origin', 'v1').status, 0);
    assert.equal(gitIn(repo, bin, 'push', '-q', 'origin', ':gone').status, 0);
    const pushed = gitIn(repo, bin, 'push', '-q', 'origin', 'main');
    assert.equal(pushed.status, 1, pushed.output);
    assert.match(pushed.output, /no-console/);
  }));

test('test 2714: in a second clone doctor notes the hook git does not read, and guard commit switches it on and writes nothing', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const repo = repository(dir);
    await switchOn(repo);
    git(repo, 'add', ATTRIBUTES);
    git(repo, 'add', '--chmod=+x', PRE_COMMIT);
    git(repo, 'commit', '-q', '--no-verify', '-m', 'guard');
    const clone = join(dir, 'clone');
    git(dir, 'clone', '-q', repo, clone);
    const doctor = await lawcheck(clone, ['doctor']);
    assert.match(doctor.stdout, /^note  guard  \.githooks\/pre-commit runs lawcheck check, and git in this clone does not run it\n  next: ask the user, then run lawcheck guard commit$/m);
    const run = await guard(clone, ['commit'], [CONFIG]);
    assert.equal(run.stdout, `lawcheck: each commit now runs lawcheck check\nset git's core.hooksPath to .githooks in this clone; ${PRE_COMMIT} was there\nundo: git config --local --unset core.hooksPath\n`);
    assert.equal(git(clone, 'status', '--porcelain'), '');
    append(clone, 'src/core/a.ts', BREACH);
    const stopped = commit(clone, bin);
    assert.equal(stopped.status, 1, stopped.output);
  }));

interface Way {
  name: string;
  files: Record<string, string>;
  // Executable files of .git or elsewhere that git itself holds.
  setup?: (repo: string) => void;
  message: string;
  lines: string;
}

const HOOK = '#!/bin/sh\necho mine\n';
const WAYS: Way[] = [
  { name: 'husky', files: { '.husky/pre-commit': 'npm test\n' }, message: 'husky runs the hooks of this repository, so Lawcheck wrote nothing', lines: 'next: add these lines to .husky/pre-commit, after what it holds:' },
  { name: 'lefthook', files: { 'lefthook.yml': 'pre-commit:\n  commands: {}\n' }, message: 'lefthook runs the hooks of this repository, so Lawcheck wrote nothing', lines: 'next: add this command under pre-commit in lefthook.yml:' },
  { name: 'pre-commit', files: { '.pre-commit-config.yaml': 'repos: []\n' }, message: 'pre-commit runs the hooks of this repository, so Lawcheck wrote nothing', lines: 'next: add this hook to the list under repos in .pre-commit-config.yaml:' },
  { name: 'a hook of .git/hooks', files: {}, setup: (repo) => executable(repo, '.git/hooks/post-checkout'), message: '.git/hooks holds the hooks git runs here, so Lawcheck wrote nothing', lines: 'next: write these lines to .git/hooks/pre-commit and make it executable:' },
  { name: 'a folder of the repository', files: {}, setup: (repo) => { executable(repo, 'tools/pre-commit'); git(repo, 'config', 'core.hooksPath', 'tools'); }, message: 'tools holds the hooks git runs here, so Lawcheck wrote nothing', lines: 'next: add these lines to tools/pre-commit, after what it holds and before any line that exits:' },
  { name: 'a .githooks that does something else', files: { '.githooks/pre-commit': HOOK }, message: '.githooks holds the hooks git runs here, so Lawcheck wrote nothing', lines: 'next: add these lines to .githooks/pre-commit, after what it holds and before any line that exits:' },
];

function executable(repo: string, path: string): void {
  write(repo, path, HOOK);
  chmodSync(join(repo, path), 0o755);
}

test('test 2715: husky, lefthook, pre-commit, a hook that is there and a hooks folder of the repository get hook-in-the-way with the lines to add, and no file or setting changes', () =>
  inTemp(async (dir) => {
    for (const [at, way] of WAYS.entries()) {
      const repo = repository(join(dir, String(at)), way.files);
      way.setup?.(repo);
      const before = git(repo, 'status', '--porcelain', '--ignored');
      const setting = hooksPath(repo);
      const run = await guard(repo, ['commit']);
      assert.equal(run.code, 2, way.name);
      assert.equal(run.stdout.split('\n')[2], `error[hook-in-the-way]  ${way.message}`, way.name);
      assert.ok(run.stdout.includes(`\n${way.lines}\n`), `${way.name}\n${run.stdout}`);
      assert.match(run.stdout, /lawcheck check --base/, way.name);
      assert.deepEqual([git(repo, 'status', '--porcelain', '--ignored'), hooksPath(repo)], [before, setting], way.name);
      for (const [path, text] of Object.entries(way.files)) assert.equal(read(repo, path), text, way.name);
    }
  }));

test('test 2716: a hooks folder the user set is left in force, and the lines it gets run only in a repository with a law', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    const hooks = join(dir, 'hooks');
    mkdirSync(hooks);
    const config = join(dir, 'gitconfig');
    write(dir, 'gitconfig', `[core]\n\thooksPath = ${hooks.split('\\').join('/')}\n`);
    const run = await lawcheck(repo, ['guard', 'commit'], { GIT_CONFIG_GLOBAL: config });
    assert.equal(run.code, 2);
    assert.match(run.stdout, /for you or this machine, and setting it for this repository would switch those hooks off/);
    assert.match(run.stdout, /\nif \[ -f '\.lawcheck\/law\.yaml' \]; then\n/);
    assert.deepEqual([existsSync(join(hooks, 'pre-commit')), hooksPath(repo)], [false, '']);
  }));

test('test 2717: an empty hooks folder of the repository gets the hook, and git keeps the setting', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const repo = repository(dir);
    mkdirSync(join(repo, 'tools'));
    git(repo, 'config', 'core.hooksPath', 'tools');
    const run = await guard(repo, ['commit'], ['tools/pre-commit', 'tools/']);
    assert.equal(run.stdout, 'lawcheck: each commit now runs lawcheck check\nwrote tools/pre-commit\nundo: delete tools/pre-commit\nnext: git add --chmod=+x tools/pre-commit, then commit it\n');
    assert.equal(hooksPath(repo), 'tools');
    append(repo, 'src/core/a.ts', BREACH);
    assert.equal(commit(repo, bin).status, 1);
  }));

test('test 2718: a law below the top, in a folder with a space, guards a commit in the main checkout and in a linked worktree', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const repo = newRepository(dir, Object.fromEntries(Object.entries(RULES).map(([path, text]) => [`my app/${path}`, text])));
    const law = join(repo, 'my app');
    assert.equal((await guard(law, ['commit'], HOOK_FILES)).code, 0);
    assert.match(read(repo, PRE_COMMIT), /^unset GIT_DIR GIT_WORK_TREE\ncd 'my app' \|\| exit 1$/m);
    git(repo, 'add', ATTRIBUTES);
    git(repo, 'add', '--chmod=+x', PRE_COMMIT);
    assert.equal(commit(repo, bin).status, 0);
    const linked = join(dir, 'linked');
    git(repo, 'worktree', 'add', '-q', linked, '-b', 'linked');
    append(linked, 'my app/src/core/a.ts', BREACH);
    const stopped = commit(linked, bin);
    assert.equal(stopped.status, 1, stopped.output);
    git(linked, 'reset', '-q', '--hard');
    write(linked, 'note.txt', 'ok\n');
    const clean = commit(linked, bin);
    assert.equal(clean.status, 0, clean.output);
  }));

test('test 2719: the lines a second law gets, pasted after the hook of the first, stop a breach of the second, and then the hook runs it already', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const repo = repository(dir, Object.fromEntries(Object.entries(RULES).map(([path, text]) => [`web/${path}`, text])));
    await switchOn(repo);
    git(repo, 'add', ATTRIBUTES);
    git(repo, 'add', '--chmod=+x', PRE_COMMIT);
    git(repo, 'commit', '-q', '--no-verify', '-m', 'guard');
    const web = join(repo, 'web');
    const shown = await guard(web, ['commit']);
    assert.equal(shown.code, 2);
    append(repo, PRE_COMMIT, shown.stdout.slice(shown.stdout.indexOf('next:')).split('\n').slice(2).join('\n'));
    assert.equal((await guard(web, ['commit'])).stdout, `lawcheck: each commit runs lawcheck check already, by ${PRE_COMMIT}\n`);
    git(repo, 'commit', '-q', '-am', 'two laws', '--no-verify');
    append(repo, 'web/src/core/a.ts', BREACH);
    const stopped = commit(repo, bin);
    assert.equal(stopped.status, 1, stopped.output);
  }));

test('test 2720: the lines pasted into a hook of .git/hooks before the first commit stop a breach', () =>
  inTemp(async (dir) => {
    const bin = shim(dir);
    const repo = join(dir, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    for (const [path, text] of Object.entries(RULES)) write(repo, path, text);
    executable(repo, '.git/hooks/pre-commit');
    const shown = await guard(repo, ['commit']);
    append(repo, '.git/hooks/pre-commit', shown.stdout.slice(shown.stdout.indexOf('next:')).split('\n').slice(2).join('\n'));
    append(repo, 'src/core/a.ts', BREACH);
    const stopped = commit(repo, bin);
    assert.equal(stopped.status, 1, stopped.output);
    assert.match(stopped.output, /no-console/);
  }));

test('test 2721: a tool whose file runs the check but is not installed is named with its install command, and a script of the project counts', () =>
  inTemp(async (dir) => {
    const cases: [string, Record<string, string>, string, string][] = [
      ['husky', { '.husky/pre-commit': 'npm run law\n', 'package.json': '{"scripts":{"law":"lawcheck check"}}\n' }, '.husky/pre-commit', 'npm install'],
      ['lefthook', { 'lefthook.yml': 'pre-commit:\n  commands:\n    law:\n      run: npx --no-install lawcheck check\n' }, 'lefthook.yml', 'lefthook install'],
      ['pre-commit', { '.pre-commit-config.yaml': 'repos:\n  - repo: local\n    hooks:\n      - id: law\n        entry: lawcheck check\n' }, '.pre-commit-config.yaml', 'pre-commit install'],
    ];
    for (const [name, files, file, install] of cases) {
      const repo = repository(join(dir, name), files);
      const run = await guard(repo, ['commit']);
      assert.equal(run.stdout, `lawcheck: ${file} runs lawcheck check, and git in this clone does not run it\nnext: ${install}\n`, name);
      assert.equal(run.code, 0, name);
    }
    const husky = join(dir, 'husky', 'repo');
    git(husky, 'config', 'core.hooksPath', '.husky/_');
    assert.equal((await guard(husky, ['commit'])).stdout, 'lawcheck: each commit runs lawcheck check already, by .husky/pre-commit\n');
  }));

test('test 2722: a package.json that names lawcheck starts it through npx, and the runner setting says otherwise', () =>
  inTemp(async (dir) => {
    const named = repository(join(dir, 'a'), { 'package.json': '{"devDependencies":{"lawcheck":"0.3.0"}}\n' });
    await switchOn(named);
    assert.match(read(named, PRE_COMMIT), /^ {2}npx --no-install lawcheck check --base "\$base" \|\| exit \$\?$/m);
    const set = repository(join(dir, 'b'), { '.lawcheck/config.yaml': 'runner: pnpm\nbase: origin/dev\n' });
    await switchOn(set);
    assert.match(read(set, PRE_COMMIT), /^base=origin\/dev\nif|^base=origin\/dev\n/m);
    assert.match(read(set, PRE_COMMIT), /^ {2}pnpm exec lawcheck check --base "\$base"/m);
  }));

test('test 2723: guard alone says which of the three run the check, in text and in JSON, and writes nothing', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    const nothing = await guard(repo);
    assert.equal(nothing.stdout, 'lawcheck: nothing runs lawcheck check by itself here\n\ncommit  off\npush    off\nci      off\n\nnext: lawcheck guard commit, and lawcheck guard ci --law both  (lawcheck docs guard says what each one catches)\n');
    await switchOn(repo);
    const one = await guard(repo);
    assert.equal(one.stdout, `lawcheck: lawcheck check runs by itself here before each commit\n\ncommit  on   (${PRE_COMMIT})\npush    off\nci      off\n\nnext: lawcheck guard ci --law both  (lawcheck docs guard says what each one catches)\n`);
    const json = await guard(repo, ['--json']);
    const document = JSON.parse(json.stdout) as { state: string; places: { place: string; on: boolean }[] };
    assert.deepEqual([document.state, document.places.map(({ place, on }) => `${place} ${on}`)], ['on', ['commit true', 'push false', 'ci false']]);
  }));

test('test 2724: an unknown word, a flag without ci, a law that is none and a law not given are usage, the last with what each law misses', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    for (const args of [['hook'], ['commit', 'push'], ['commit', '--law', 'own'], ['ci', '--law', 'mine'], ['ci', '--law', 'own', '--on', 'jenkins']]) {
      const run = await guard(repo, args);
      assert.equal(run.code, 2, args.join(' '));
      assert.match(run.stdout, /^error\[usage\]/m, args.join(' '));
    }
    const run = await guard(repo, ['ci']);
    assert.equal(run.code, 2);
    assert.match(run.stdout, /lawcheck guard ci takes --law own, base or both/);
    assert.match(run.stdout, /\n {2}both: catches both, and runs twice/);
  }));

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
