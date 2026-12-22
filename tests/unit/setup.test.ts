import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { belowPart, findRoot, lawsBelow as lawsBelowWith, locate as locateWith, noGit, notInitialized as notInitializedWith } from '../../dist/steps/opening/root.js';
import { fromCwd } from '../../dist/steps/opening/targets.js';
import { Stop } from '../../dist/core/report/errors.js';
import { touchesLaw } from '../../dist/core/report/paths.js';
import { nearPart } from '../../dist/core/text/near.js';
import { inTemp, newRepository, write } from '../acceptance/helpers.ts';
import { platformSkip } from '../harness/tool.ts';
import { tools } from '../../dist/thread.js';

const { git: toolGit, disk } = tools;


const locate = (cwd: string) => locateWith(tools, cwd);

const lawsBelow = (cwd: string) => lawsBelowWith(toolGit, cwd);

const notInitialized = (cwd?: string) => notInitializedWith(toolGit, cwd);

test('commands-slice §2: a path typed from a directory below the root is made relative to the root, and one outside is usage', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'lawcheck-setup-')));
  try {
    mkdirSync(join(dir, 'src/core'), { recursive: true });
    assert.equal(fromCwd(disk, dir, join(dir, 'src/core'), 'price.ts'), 'src/core/price.ts');
    assert.equal(fromCwd(disk, dir, join(dir, 'src'), '..'), '.');
    assert.equal(fromCwd(disk, dir, dir, 'src/'), 'src');
    for (const word of ['../x', '/etc/passwd']) {
      assert.throws(() => fromCwd(disk, dir, dir, word), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'usage');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check-slice §2: locate stops with not-initialized without a law', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lawcheck-setup-'));
  try {
    assert.throws(() => locate(dir), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'not-initialized');
    mkdirSync(join(dir, '.lawcheck'));
    writeFileSync(join(dir, '.lawcheck/law.yaml'), 'lawcheck: 0.1.0\n');
    assert.equal(locate(dir), realpathSync(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('commands-slice §8: the law and the rule files are what a change of the law touches', () => {
  assert.ok(touchesLaw('.lawcheck/law.yaml'));
  assert.ok(touchesLaw('.lawcheck/rules/no-todo.mjs'));
  assert.ok(touchesLaw('.lawcheck/rules/lib/shared.mjs'));
  assert.ok(touchesLaw('.lawcheck/config.yaml'));
  assert.ok(!touchesLaw('.lawcheck/verdicts'));
  assert.ok(!touchesLaw('src/.lawcheck/law.yaml'));
});

test('check-slice §2: the nearest id within two edits', () => {
  assert.equal(nearPart('no-tod', ['no-todo', 'no-console']), " (did you mean 'no-todo'?)");
  assert.equal(nearPart('zzz', ['no-todo']), '');
});

test('R-43: no law is named with the laws below it, as many as three and then a count', async () => {
  assert.equal(belowPart(['a']), '; the laws below it are in a');
  assert.equal(belowPart(['a', 'b', 'c']), '; the laws below it are in a, b, c');
  assert.equal(belowPart(['a', 'b', 'c', 'd']), '; the laws below it are in a, b, c, and 1 more');
  assert.equal(belowPart(['a', 'b', 'c', 'd', 'e', 'f']), '; the laws below it are in a, b, c, and 3 more');
  assert.deepEqual(notInitialized(), { code: 'not-initialized', file: null, line: null, message: 'no .lawcheck/law.yaml in this directory or any above it' });
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': 'lawcheck: 0.1.0\n', 'pkg/b/.lawcheck/law.yaml': 'lawcheck: 0.1.0\n', 'pkg/a/.lawcheck/law.yaml': 'lawcheck: 0.1.0\n', 'src/x.ts': 'x\n' });
    assert.deepEqual(lawsBelow(repo), ['pkg/a', 'pkg/b']);
    assert.deepEqual(notInitialized(join(repo, 'src')), { code: 'not-initialized', file: null, line: null, message: 'no .lawcheck/law.yaml in this directory or any above it' });
    const bare = newRepository(join(dir, 'bare'), { 'one/.lawcheck/law.yaml': 'lawcheck: 0.1.0\n' });
    assert.deepEqual(notInitialized(bare), {
      code: 'not-initialized',
      file: null,
      line: null,
      message: 'no .lawcheck/law.yaml in this directory or any above it; the laws below it are in one',
      next: 'cd one, where a law is, then run lawcheck check',
    });
    assert.deepEqual(lawsBelow(join(dir, 'not-a-repository')), []);
  });
});

test('R-43: the root of the law is the nearest folder above that holds something at the place of the law file, so a folder there is a law that cannot be read, not no law', async () => {
  await inTemp(async (dir) => {
    const root = join(dir, 'root');
    write(root, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n');
    mkdirSync(join(root, 'a/b/c'), { recursive: true });
    assert.equal(locate(join(root, 'a/b/c')), realpathSync(root));
    mkdirSync(join(root, 'a/.lawcheck/law.yaml'), { recursive: true });
    assert.equal(locate(join(root, 'a')), realpathSync(join(root, 'a')));
    assert.equal(locate(join(root, 'a/b/c')), realpathSync(join(root, 'a')));
    assert.equal(locate(root), realpathSync(root));
    assert.throws(() => locate(join(dir, 'other')), (error: unknown) => error instanceof Stop && error.errors[0]!.code === 'not-initialized');
  });
});

test('R-43: a git that cannot see the work tree is no-git, with the repair git itself asks for when there is one', () => {
  assert.deepEqual(noGit(toolGit, '/x', 'git does not see a work tree here: fatal: not a git repository (or any of the parent directories): .git'), {
    code: 'no-git',
    file: null,
    line: null,
    message: 'git does not see a work tree here: fatal: not a git repository (or any of the parent directories): .git',
  });
  assert.deepEqual(noGit(toolGit, '/x', "git does not see a work tree here: fatal: detected dubious ownership in repository at '/x'"), {
    code: 'no-git',
    file: null,
    line: null,
    message: "git does not see a work tree here: fatal: detected dubious ownership in repository at '/x'",
    next: 'let git trust the repository: git config --global --add safe.directory /x, then run lawcheck check',
    command: 'git config --global --add safe.directory /x',
  });
});

test('R-43: a law file that this user may not look at is still the law of that folder, so the root is not taken from a folder above it', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await inTemp(async (dir) => {
    const top = join(dir, 'top');
    write(top, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n');
    const inner = join(top, 'inner');
    write(inner, '.lawcheck/law.yaml', 'lawcheck: 0.1.0\n');
    chmodSync(join(inner, '.lawcheck'), 0o000);
    try {
      assert.throws(() => statSync(join(inner, '.lawcheck/law.yaml')), (error: unknown) => (error as NodeJS.ErrnoException).code === 'EACCES');
      assert.equal(findRoot(disk, inner), realpathSync(inner));
      assert.equal(findRoot(disk, top), realpathSync(top));
    } finally {
      chmodSync(join(inner, '.lawcheck'), 0o755);
    }
  });
});
