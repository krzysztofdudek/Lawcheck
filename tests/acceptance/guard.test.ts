import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { append, git, GIT_ENV, inTemp, lawcheck, newRepository, read, write } from './helpers.ts';
import { RULES, BREACH, PRE_COMMIT, ATTRIBUTES, CONFIG, HOOK_FILES, shim, repository, gitIn, commit, guard, switchOn, head, hooksPath } from './guard-shared.ts';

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
  { name: 'lefthook', files: { 'lefthook.yml': 'pre-commit:\n  commands: {}\n' }, message: 'lefthook runs the hooks of this repository, so Lawcheck wrote nothing', lines: 'next: add this command under commands of pre-commit in lefthook.yml:' },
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

test('test 2766: a hook that is there in the folder the user set, named from the root of the disk, gets lines to add to it and is left as it is', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    const hooks = join(dir, 'hooks').split('\\').join('/');
    write(dir, 'hooks/pre-commit', '#!/bin/sh\necho hi\n');
    chmodSync(join(dir, 'hooks/pre-commit'), 0o755);
    write(dir, 'gitconfig', `[core]\n\thooksPath = ${hooks}\n`);
    const run = await lawcheck(repo, ['guard', 'commit'], { GIT_CONFIG_GLOBAL: join(dir, 'gitconfig') }, { expect: { writes: [] } });
    assert.equal(run.code, 2);
    assert.ok(run.stdout.includes(`next: add these lines to ${hooks}/pre-commit, after what it holds and before any line that exits:`), run.stdout);
    assert.doesNotMatch(run.stdout, /^#!\/bin\/sh$/m);
    assert.equal(read(dir, 'hooks/pre-commit'), '#!/bin/sh\necho hi\n');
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

test('test 2721: a tool whose file runs the check but is not installed is named with its install command, and a script of the project is not known', () =>
  inTemp(async (dir) => {
    const cases: [string, Record<string, string>, string, string][] = [
      ['husky', { '.husky/pre-commit': 'lawcheck check\n' }, '.husky/pre-commit', 'npm install'],
      ['lefthook', { 'lefthook.yml': 'pre-commit:\n  commands:\n    law:\n      run: npx --no-install lawcheck check\n' }, 'lefthook.yml', 'lefthook install'],
      ['pre-commit', { '.pre-commit-config.yaml': 'repos:\n  - repo: local\n    hooks:\n      - id: law\n        entry: lawcheck check\n        language: system\n        pass_filenames: false\n        always_run: true\n' }, '.pre-commit-config.yaml', 'pre-commit install'],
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
    const script = repository(join(dir, 'script'), { '.husky/pre-commit': 'npm run law\n', 'package.json': '{"scripts":{"law":"lawcheck check"}}\n' });
    assert.match((await guard(script)).stdout, /^commit  not known  \(\.husky\/pre-commit: npm run law\)$/m);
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

test('test 2764: in a linked worktree core.hooksPath = .git/hooks names no folder, git runs no hook there, and doctor and guard say so and write nothing', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    git(repo, 'config', '--local', 'core.hooksPath', '.git/hooks');
    write(repo, '.git/hooks/pre-commit', '#!/bin/sh\nlawcheck check || exit 1\n');
    chmodSync(join(repo, '.git/hooks/pre-commit'), 0o755);
    const tree = join(dir, 'tree');
    git(repo, 'worktree', 'add', '-q', tree);
    const said = 'core.hooksPath names .git/hooks, a folder this worktree does not have, so git runs no hook here';
    for (const place of ['commit', 'push']) {
      const run = await guard(tree, [place]);
      assert.equal(run.code, 2, run.stdout);
      assert.ok(run.stdout.includes(`error[hook-in-the-way]  ${said}, and Lawcheck wrote nothing`), run.stdout);
    }
    assert.match((await guard(tree)).stdout, /^commit  off$/m);
    const doctor = await lawcheck(tree, ['doctor']);
    assert.ok(doctor.stdout.includes(said), doctor.stdout);
    assert.doesNotMatch(doctor.stdout, /before each commit \(/);
  }));

// Windows and root ignore a folder's mode, so the refusal of the system is made up inside the tool.
const SHUT = `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const stat = fs.statSync;
fs.statSync = (path, ...rest) => {
  if (String(path).endsWith('shut')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
  return stat(path, ...rest);
};
syncBuiltinESMExports();
`;

test('test 2765: a hooks folder behind a link to nothing, or one that may not be opened, gets a named error and no write', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    write(dir, 'shut.mjs', SHUT);
    const refused = async (folder: string, why: string, env: Record<string, string> = {}): Promise<void> => {
      git(repo, 'config', '--local', 'core.hooksPath', folder);
      for (const place of ['commit', 'push']) {
        const run = await lawcheck(repo, ['guard', place], env, { expect: { writes: [] } });
        assert.equal(run.code, 2, run.stdout);
        assert.ok(run.stdout.includes(`error[hook-in-the-way]  core.hooksPath names ${folder}, ${why}, so git runs no hook here`), run.stdout);
      }
    };
    symlinkSync(join(dir, 'gone'), join(repo, 'dead'), 'junction');
    await refused('dead', 'a folder behind a link to nothing');
    await refused('dead/hooks', 'a folder behind a link to nothing');
    mkdirSync(join(repo, 'shut'));
    await refused('shut', 'a folder you may not open', { NODE_OPTIONS: `--import=${pathToFileURL(join(dir, 'shut.mjs')).href}` });
  }));

test('test 2767: a hooks folder that is only missing gets the hook, and a file on the way to it gets a named error and no write', () =>
  inTemp(async (dir) => {
    const repo = repository(dir);
    write(repo, 'plain', 'x\n');
    for (const folder of ['plain', 'plain/hooks', 'plain/deeper/hooks']) {
      git(repo, 'config', '--local', 'core.hooksPath', folder);
      const run = await lawcheck(repo, ['guard', 'commit'], {}, { expect: { writes: [] } });
      assert.equal(run.code, 2, run.stdout);
      assert.ok(run.stdout.includes(`error[hook-in-the-way]  core.hooksPath names ${folder}, a folder this worktree does not have, so git runs no hook here`), run.stdout);
    }
    git(repo, 'config', '--local', 'core.hooksPath', 'tools/hooks');
    const made = await guard(repo, ['commit'], [CONFIG, 'tools/hooks/pre-commit', ATTRIBUTES]);
    assert.equal(made.code, 0, made.stdout);
    assert.ok(existsSync(join(repo, 'tools', 'hooks', 'pre-commit')), made.stdout);
  }));
