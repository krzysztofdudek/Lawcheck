import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, baseRepo, fixtureConfig, GIT_ENV, ownGuard, sh } from './fixture.ts';
import { withoutTypeStrippingWarning } from '../harness/warnings.ts';
import { judge, render } from './guard.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));

test('question 95: the suite guard, with no guard on the base, the entry point says not judged and passes', () => {
  const files = { ...BASE };
  for (const path of Object.keys(files)) if (path.startsWith('tests/guard/') || path === 'tests/weakenings.md') delete files[path];
  const repo = baseRepo(files);
  try {
    writeFileSync(join(repo.dir, 'tests/real/hono.expected'), 'src/index.ts  ok\n');
    sh(repo.dir, ['commit', '-q', '-a', '-m', 'a weakening']);
    const run = spawnSync(process.execPath, [join(HERE, 'from-base.ts'), '--repo', repo.dir, '--base', 'main', '--head', 'work'], { env: GIT_ENV, encoding: 'utf8' });
    assert.equal(withoutTypeStrippingWarning(run.stderr), '');
    assert.equal(run.status, 0);
    assert.match(run.stdout, /^suite guard: not judged {2}the base [0-9a-f]{7} has no suite guard yet\n$/);
    const zero = spawnSync(process.execPath, [join(HERE, 'from-base.ts'), '--repo', repo.dir, '--base', '0000000000000000000000000000000000000000', '--head', 'work'], { env: GIT_ENV, encoding: 'utf8' });
    assert.equal(zero.status, 0);
    assert.equal(zero.stdout, 'suite guard: not judged  no base commit (0000000000000000000000000000000000000000)\n');
  } finally {
    repo.done();
  }
});

test('question 95: the suite guard, a base that holds the guard\'s files but not its entry point fails as could not run', () => {
  for (const keep of ['tests/guard/check.ts', 'tests/weakenings.md']) {
    const files = { ...BASE };
    for (const path of Object.keys(files)) if ((path.startsWith('tests/guard/') || path === 'tests/weakenings.md') && path !== keep) delete files[path];
    const repo = baseRepo(files);
    try {
      const run = spawnSync(process.execPath, [join(HERE, 'from-base.ts'), '--repo', repo.dir, '--base', 'main', '--head', 'work'], { env: GIT_ENV, encoding: 'utf8' });
      assert.equal(run.status, 1, keep);
      assert.match(run.stdout, new RegExp(`^suite guard: could not run {2}the base [0-9a-f]{7} holds ${keep === 'tests/weakenings.md' ? 'tests/weakenings\\.md' : 'tests/guard'} but no tests/guard/cli\\.ts\\n$`), keep);
    } finally {
      repo.done();
    }
  }
});

test('question 95: the suite guard, the command exits 2 with a reason when it cannot judge', () => {
  const repo = baseRepo();
  try {
    const run = spawnSync(process.execPath, [join(HERE, 'cli.ts'), '--repo', repo.dir, '--base', 'nope'], { env: GIT_ENV, encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.equal(run.stdout, '');
    assert.equal(withoutTypeStrippingWarning(run.stderr), `suite guard: could not run: the base 'nope' is not a commit in ${repo.dir}\n`);
    const usage = spawnSync(process.execPath, [join(HERE, 'cli.ts'), '--bogus'], { env: GIT_ENV, encoding: 'utf8' });
    assert.equal(usage.status, 2);
    assert.equal(withoutTypeStrippingWarning(usage.stderr), "suite guard: unknown argument '--bogus'\nusage: node tests/guard/cli.ts [--repo <dir>] [--base <rev>] [--head <rev>] [--json]\n");
  } finally {
    repo.done();
  }
});

const WORKFLOWS = ['ci', 'weekly', 'nightly'];

function workflowRepo(ledger: string): ReturnType<typeof baseRepo> {
  const files = { ...BASE, 'tests/weakenings.md': BASE['tests/weakenings.md']! + ledger };
  for (const name of WORKFLOWS) files[`.github/workflows/${name}.yml`] = `name: ${name}\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n`;
  const repo = baseRepo(files);
  for (const name of WORKFLOWS) writeFileSync(join(repo.dir, `.github/workflows/${name}.yml`), `name: ${name}\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n      - run: npm test\n`);
  sh(repo.dir, ['commit', '-q', '-a', '-m', 'the workflows change']);
  return repo;
}

test('R-116: the row the guard suggests for several refused files of a folder, landed on the base as printed, passes them, though another file of the folder is refused for another reason', () => {
  const heldRow = '| 2026-11-17 | .github/workflows/nightly.yml | ci-changed | an earlier change of this file | .github/workflows/nightly.yml; approves 0123456789abcdef | owner |\n';
  const suggested: string[] = [];
  const first = workflowRepo(heldRow);
  try {
    const report = judge(first.dir, { base: 'main', head: 'work' }, fixtureConfig(), '2026-11-15');
    assert.deepEqual(report.findings.map((f) => [f.kind, f.subject, f.cleared]), [...WORKFLOWS].sort().map((name) => ['ci-changed', `.github/workflows/${name}.yml`, false]));
    const text = render(report);
    for (const line of text.split('\n')) if (line.trim().startsWith('| 2026-11-15 |')) suggested.push(line.trim().replace('<why the suite may get weaker here>', 'the workflows install first').replace('<anchor>', '.github/workflows/ci.yml'));
    assert.equal(suggested.length, 2, text);
    assert.ok(suggested.some((row) => row.includes('| .github/workflows/** |')), text);
  } finally {
    first.done();
  }
  const landed = workflowRepo(`${heldRow}${suggested.join('\n')}\n`);
  try {
    const report = judge(landed.dir, { base: 'main', head: 'work' }, fixtureConfig(), '2026-11-15');
    assert.deepEqual(report.findings.filter((f) => !f.cleared).map((f) => [f.subject, f.why]), []);
    assert.equal(report.passed, true, render(report));
  } finally {
    landed.done();
  }
});

function manyExpected(files: { [path: string]: string }): { dir: string; root: string; done: () => void } {
  const repo = baseRepo({ ...files, ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`tests/real/case-${i}.expected`, 'a\n'])) });
  for (let i = 0; i < 400; i++) writeFileSync(join(repo.dir, `tests/real/case-${i}.expected`), 'b\n');
  sh(repo.dir, ['commit', '-q', '-a', '-m', 'four hundred expected outputs change']);
  return repo;
}

function toFileAndToPipe(entry: string, repo: { dir: string; root: string }): { file: string; pipe: string } {
  const args = [entry, '--repo', repo.dir, '--base', 'main', '--head', 'work', '--json'];
  const target = join(repo.root, 'report.json');
  const fd = openSync(target, 'w');
  try {
    spawnSync(process.execPath, args, { env: GIT_ENV, stdio: ['ignore', fd, 'pipe'] });
  } finally {
    closeSync(fd);
  }
  const piped = spawnSync(process.execPath, args, { env: GIT_ENV, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { file: readFileSync(target, 'utf8'), pipe: piped.stdout };
}

test('R-118: the report of the guard reaches a pipe whole, as it reaches a file, from the command and from the base\'s copy of it', () => {
  const direct = manyExpected(BASE);
  try {
    const out = toFileAndToPipe(join(HERE, 'cli.ts'), direct);
    assert.ok(out.file.length > 200_000, `the report is ${out.file.length} bytes`);
    assert.equal(out.pipe.length, out.file.length);
    assert.equal(out.pipe, out.file);
  } finally {
    direct.done();
  }
  const copied = manyExpected({ ...BASE, ...ownGuard() });
  try {
    const out = toFileAndToPipe(join(HERE, 'from-base.ts'), copied);
    assert.ok(out.file.length > 200_000, `the report is ${out.file.length} bytes`);
    assert.equal(out.pipe, out.file);
  } finally {
    copied.done();
  }
});
