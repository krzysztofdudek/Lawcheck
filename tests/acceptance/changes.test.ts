import { test } from 'node:test';
import { fakeWrites, platformSkip } from '../harness/tool.ts';
import { chmodSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { append, check, D, D_PATH, findingLines, git, lawcheck, NOTHING_CHANGED, read, TEST3, TEST4, withSample, write } from './helpers.ts';

test('test 1: nothing changed', async () => {
  await withSample(async (s) => {
    const run = await check(s);
    assert.equal(run.stdout, NOTHING_CHANGED);
    assert.equal(run.code, 0);
  });
});

test('test 2: the passing run', async () => {
  await withSample(async (s) => {
    append(s, 'src/cli/main.ts', "console.log('done');\n");
    const run = await check(s);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main)\n');
    assert.equal(run.code, 0);
  });
});

test('test 3: the failing run', async () => {
  await withSample(async (s) => {
    write(s, D_PATH, D);
    const run = await check(s, '--full', '--base', 'main');
    assert.equal(run.stdout, TEST3);
    assert.equal(run.code, 1);
  });
});

test('test 4: add D', async () => {
  await withSample(async (s) => {
    write(s, D_PATH, D);
    const run = await check(s);
    assert.equal(run.stdout, TEST4);
    assert.equal(run.code, 1);
  });
});

test('test 5: add D and commit it', async () => {
  await withSample(async (s) => {
    write(s, D_PATH, D);
    git(s, 'add', '-A');
    git(s, 'commit', '-q', '-m', 'discount');
    const run = await check(s);
    assert.equal(run.stdout, TEST4);
    assert.equal(run.code, 1);
  });
});

test('test 2042: an error on a line the change left alone is debt and passes, and the same error on a new line fails the run', async () => {
  await withSample(async (s) => {
    append(s, 'src/core/price.ts', '// end\n');
    const run = await check(s);
    assert.deepEqual([run.stdout, run.code], ['lawcheck: PASS  1 changed file (against main), 1 finding in debt\n', 0]);
    append(s, 'src/core/price.ts', "console.log('x');\n");
    const worse = await check(s);
    assert.deepEqual(findingLines(worse.stdout), ['src/core/price.ts:6  error[no-console]  writes to the terminal with console.log']);
    assert.equal(worse.code, 1);
  });
});

test('test 7: an advisory finding is a warning and passes', async () => {
  await withSample(async (s) => {
    append(s, 'src/core/tax.ts', '// TODO again\n');
    const run = await check(s);
    assert.equal(
      run.stdout,
      [
        'lawcheck: PASS  1 warning in 1 changed file (against main), 1 finding in debt',
        '',
        'src/core/tax.ts:3  warning[no-todo]  TODO without an issue number',
        '  why:  A TODO without an issue number gets forgotten.',
        '',
      ].join('\n'),
    );
    assert.doesNotMatch(run.stdout, /next:/);
    assert.equal(run.code, 0);
  });
});

test('test 8: the rules of every type on the way down bind the file', async () => {
  await withSample(async (s) => {
    append(s, 'src/cli/main.ts', '// TODO flags\n');
    const run = await check(s);
    assert.deepEqual(findingLines(run.stdout), ['src/cli/main.ts:3  warning[no-todo]  TODO without an issue number']);
  });
});

test('test 9: content narrows a type', async () => {
  await withSample(async (s) => {
    write(s, 'tools/notes.mjs', '// TODO later\n');
    write(s, 'tools/ship.js', '#!/usr/bin/env node\n// TODO later\n');
    const run = await check(s);
    assert.deepEqual(findingLines(run.stdout), ['tools/ship.js:2  warning[no-todo]  TODO without an issue number']);
    assert.match(run.stdout.split('\n')[0]!, /2 changed files/);
  });
});

test('test 10: an exclusion leaves a file without a type', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/api.d.ts', 'console.log(1);\n');
    const run = await check(s);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main)\n');
  });
});

test('test 11: a file git ignores is not there', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/gen.ts', 'console.log(1);\n');
    write(s, '.gitignore', 'src/core/gen.ts\n');
    const run = await check(s);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main)\n');
  });
});

test('test 12: a path with letters outside ASCII', async () => {
  await withSample(async (s) => {
    write(s, 'src/core/żółw.ts', 'console.log(1);\n');
    const run = await check(s);
    assert.deepEqual(findingLines(run.stdout), ['src/core/żółw.ts:1  error[no-console]  writes to the terminal with console.log']);
    assert.equal(run.code, 1);
  });
  await withSample(
    async (s) => {
      append(s, 'src/core/zażółć gęślą.ts', 'console.log(2);\n');
      const run = await check(s);
      assert.deepEqual(findingLines(run.stdout), ['src/core/zażółć gęślą.ts:2  error[no-console]  writes to the terminal with console.log']);
      assert.equal(run.code, 1);
    },
    { onMain: (s) => write(s, 'src/core/zażółć gęślą.ts', 'console.log(1);\n') },
  );
});

test('test 13: renames, deletions and staged edits', async () => {
  await withSample(async (s) => {
    git(s, 'mv', 'src/core/price.ts', 'src/core/cost.ts');
    const run = await check(s);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main), 1 finding in debt\n');
    assert.equal(run.code, 0);
    const full = await check(s, '--full', '--base', 'main');
    assert.ok(findingLines(full.stdout).some((line) => line.startsWith('src/core/cost.ts:2  warning[no-console]')), full.stdout);
  });
  await withSample(async (s) => {
    git(s, 'rm', '-q', 'src/core/price.ts');
    const run = await check(s);
    assert.equal(run.stdout, NOTHING_CHANGED);
    assert.equal(run.code, 0);
  });
  await withSample(async (s) => {
    append(s, 'src/core/price.ts', 'console.log(1);\n');
    git(s, 'add', 'src/core/price.ts');
    const run = await check(s);
    assert.deepEqual(findingLines(run.stdout), ['src/core/price.ts:5  error[no-console]  writes to the terminal with console.log']);
    assert.equal(run.code, 1);
  });
});

test('test 14: the root below the top of the git tree', async () => {
  await withSample(
    async (s) => {
      write(s, `pkg/${D_PATH}`, D);
      append(s, 'top.txt', 'x\n');
      const run = await check(join(s, 'pkg', 'src'), '--full', '--base', 'main');
      assert.equal(run.stdout, TEST3);
      assert.equal(run.code, 1);
    },
    { under: 'pkg', top: (repo) => write(repo, 'top.txt', 'top\n') },
  );
});

test('check-slice §4: a change of the mode alone counts', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withSample(async (s) => {
    chmodSync(join(s, 'src/core/price.ts'), 0o755);
    const run = await check(s);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main), 1 finding in debt\n');
    assert.equal(run.code, 0);
  });
});

test('check-slice §4: a file staged and then put back is not in the change', async () => {
  await withSample(async (s) => {
    const original = read(s, 'src/core/price.ts');
    append(s, 'src/core/price.ts', '// end\n');
    git(s, 'add', 'src/core/price.ts');
    write(s, 'src/core/price.ts', original);
    const run = await check(s);
    assert.equal(run.stdout, NOTHING_CHANGED);
    assert.equal(run.code, 0);
  });
});

// git reads a file whose time is not older than the index by its content; the second the index was written is set here, as a commit or git add a moment before the edit would leave it.
test('test 13: an edit that keeps the size, made in the second git last wrote the index, is in the change', async () => {
  await withSample(async (s) => {
    const second = Math.floor(Date.now() / 1000) - 60;
    const file = join(s, 'src/core/price.ts');
    git(s, 'config', 'core.trustctime', 'false');
    utimesSync(file, second, second);
    git(s, 'update-index', '--refresh');
    const before = read(s, 'src/core/price.ts');
    const after = before.replace("'pricing'", "'Pricing'");
    assert.equal(after.length, before.length);
    write(s, 'src/core/price.ts', after);
    utimesSync(file, second, second);
    utimesSync(join(s, '.git', 'index'), second, second);
    const run = await check(s);
    assert.equal(run.stdout, 'lawcheck: PASS  1 changed file (against main), 1 finding in debt\n');
    assert.equal(run.code, 0);
    assert.equal(git(s, 'diff', '--name-only', 'main'), 'src/core/price.ts\n');
  });
});

// A clean filter stores other bytes than the file holds, as Git LFS does; Lawcheck runs no filter, so such a file not older than the index, as every file of a fresh checkout is, would read as changed.
test('test 13: a file under a clean filter, in the second git last wrote the index, is in the change only when its time or size differs', async () => {
  await withSample(async (s) => {
    const second = Math.floor(Date.now() / 1000) - 60;
    const file = join(s, 'src/core/tax.ts');
    git(s, 'config', 'filter.up.clean', 'tr a-z A-Z');
    git(s, 'config', 'filter.up.smudge', 'tr A-Z a-z');
    git(s, 'config', 'core.trustctime', 'false');
    mkdirSync(join(s, '.git', 'info'), { recursive: true });
    writeFileSync(join(s, '.git', 'info', 'attributes'), 'src/core/tax.ts filter=up\n');
    git(s, 'rm', '-q', '--cached', 'src/core/tax.ts');
    git(s, 'add', 'src/core/tax.ts');
    git(s, 'commit', '-q', '-m', 'filtered');
    utimesSync(file, second, second);
    git(s, 'update-index', '--refresh');
    utimesSync(join(s, '.git', 'index'), second, second);
    assert.equal(git(s, 'diff', '--name-only', 'HEAD'), '');
    assert.equal((await check(s, '--base', 'HEAD')).stdout, 'lawcheck: PASS  nothing changed against HEAD\n');
    const ahead = Math.floor(Date.now() / 1000) + 30;
    utimesSync(file, ahead, ahead);
    git(s, 'update-index', '--refresh');
    utimesSync(join(s, '.git', 'index'), ahead, ahead);
    assert.equal(git(s, 'diff', '--name-only', 'HEAD'), '');
    assert.equal((await check(s, '--base', 'HEAD')).stdout, 'lawcheck: PASS  nothing changed against HEAD\n', 'a check in the second a checkout ended');
    write(s, 'src/core/tax.ts', read(s, 'src/core/tax.ts').replace('0.23', '0.24'));
    utimesSync(file, ahead, ahead);
    assert.equal(git(s, 'diff', '--name-only', 'HEAD'), 'src/core/tax.ts\n', 'git reads the file by its content in the second it wrote the index');
    assert.equal((await check(s, '--base', 'HEAD')).stdout, 'lawcheck: PASS  nothing changed against HEAD\n', 'an edit that keeps the size, at the time of the index entry, is not in the change');
    const price = join(s, 'src/core/price.ts');
    utimesSync(price, ahead + 0.5, ahead + 0.5);
    git(s, 'update-index', 'src/core/price.ts');
    const belowSecond = !/mtime: \d+:0\n/.test(git(s, 'ls-files', '--debug', 'src/core/price.ts'));
    utimesSync(file, ahead + 0.5, ahead + 0.5);
    const edited = (await check(s, '--base', 'HEAD')).stdout;
    if (belowSecond) assert.match(edited, /^lawcheck: (PASS|FAIL) {2}.*1 changed file/, 'an edit that keeps the size, a half second after the index entry, is in the change when git compares below the second');
    else assert.equal(edited, 'lawcheck: PASS  nothing changed against HEAD\n', 'the same edit is not in the change when git compares whole seconds');
    write(s, 'src/core/tax.ts', `${read(s, 'src/core/tax.ts')}console.log(rate);\n`);
    const run = await check(s, '--base', 'HEAD');
    assert.equal(run.stdout.split('\n')[0], 'lawcheck: FAIL  1 error, 1 warning in 1 changed file (against HEAD)');
  });
});

test('check-slice §4: every git command runs with GIT_OPTIONAL_LOCKS=0, in the order of the table', async (t) => {
  const skip = platformSkip('the whole test');
  if (skip !== null) return t.skip(skip);
  await withSample(async (s, dir) => {
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const bin = join(dir, 'bin');
    const log = join(dir, 'git.log');
    fakeWrites(dir, ['git.log']);
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\nprintf '%s %s\\n' "\${GIT_OPTIONAL_LOCKS-unset}" "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
    write(s, D_PATH, D);
    const run = await lawcheck(s, ['check', '--base', 'main'], { PATH: `${bin}:${process.env.PATH}` });
    assert.equal(run.code, 1);
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    assert.ok(lines.every((line) => line.startsWith('0 ')), lines.join('\n'));
    const commands = lines.map((line) => line.slice(2).replace(/[0-9a-f]{40}/g, '<sha>'));
    assert.deepEqual(commands, [
      'config -z --name-only --get-regexp ^filter\\.',
      '--version',
      'rev-parse --is-inside-work-tree',
      'ls-files -z --cached --others --exclude-standard',
      'rev-parse --verify --quiet HEAD^{commit}',
      'rev-parse --verify --quiet --end-of-options main^{commit}',
      'merge-base HEAD <sha>',
      'rev-parse --git-path index',
      'diff --no-ext-diff --no-textconv --ignore-submodules=all -z --name-only --no-renames --relative <sha> --',
      'ls-files -z --others --exclude-standard',
      'ls-files -v -z',
      'rev-parse --show-toplevel',
      'ls-files -z --stage',
      'rev-parse --verify --quiet --end-of-options main^{commit}',
      'merge-base HEAD <sha>',
      'cat-file --batch',
      'ls-tree -r -z <sha> --',
    ]);
  });
});
