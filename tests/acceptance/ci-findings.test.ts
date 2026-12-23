import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { example } from '../harness/examples.ts';
import { withFake } from './fake-reviewer.ts';
import { append, atOnce, findingLines, git, GIT_ENV, inTemp, lawcheck, newRepository, NO_CONSOLE, NO_TODO, withR, write } from './helpers.ts';
import { ANNOTATED_LAW, OPENAI_CONFIG, REVIEWED_LAW, REVIEWER_RULE, type Step, clone, page, sections, standIn, steps, workflow } from './ci-docs-bench.ts';

const findings = readFileSync(new URL('../../docs/ci-findings.md', import.meta.url), 'utf8');

const todo = (name: string) => `export const ${name} = 1; // TODO tidy\n`;

type Shell = (script: string, extra?: NodeJS.ProcessEnv) => Promise<{ status: number | string | null; stdout: string; stderr: string }>;

function recipeRepository(dir: string): { work: string; shell: Shell } {
  const work = clone(dir, { '.gitignore': 'node_modules/\n', '.lawcheck/law.yaml': ANNOTATED_LAW, '.lawcheck/rules/no-console.mjs': NO_CONSOLE, '.lawcheck/rules/no-todo.mjs': NO_TODO, 'src/core/old.ts': "export const old = () => console.log('old');\n" });
  write(work, 'src/core/total.ts', 'export function total(price: number): number {\n  console.log(price);\n  // TODO tidy\n  return price;\n}\n');
  standIn(work);
  write(work, '.github/lawcheck-annotations.mjs', example('annotations-script') + '\n');
  write(work, 'scripts/lawcheck-code-quality.mjs', example('code-quality-script') + '\n');
  const env = { ...GIT_ENV, npm_config_update_notifier: 'false' };
  let scripts = 0;
  const shell: Shell = (script, extra = {}) => {
    const name = `script-${scripts++}.sh`;
    write(dir, name, `set -e\n${script}\n`);
    return new Promise((done) => execFile('sh', [join(dir, name)], { cwd: work, env: { ...env, ...extra }, encoding: 'utf8' }, (error, stdout, stderr) => done({ status: error === null ? 0 : (error.code ?? null), stdout, stderr })));
  };
  return { work, shell };
}

async function annotations(work: string, shell: Shell): Promise<void> {
  const annotate = (...args: string[]) => shell(`${example('annotations-step')}\ncheck_and_annotate ${args.join(' ')}`, { GITHUB_WORKSPACE: work });

  // The four steps and the plain check only read the repository, so they run at once; the check starts last, once every step has written its script, because the harness takes a file that appears in the folder during a run for a change the run made.
  const [plain, full, strict, refused, plainRun] = await Promise.all([annotate('--base', 'origin/main'), annotate('--base', 'origin/main', '--full'), annotate('--base', 'origin/main', '--strict'), annotate('--base', 'origin/nope'), lawcheck(work, ['check', '--json', '--base', 'origin/main'])]);
  assert.equal(plain.status, 1, plain.stdout + plain.stderr);
  assert.equal(
    plain.stdout,
    ['::error title=no-console,file=src/core/total.ts,line=2::writes to the terminal with console.log', '::warning title=no-todo,file=src/core/total.ts,line=3::TODO without an issue number', 'next: fix src/core/total.ts:2', ''].join('\n'),
    'a finding that blocks is an error, an advisory one a warning, and the debt is not in a plain check',
  );
  const plainJson = JSON.parse(plainRun.stdout);
  assert.equal(plainJson.summary.debt, 0, 'a plain check holds no debt');
  assert.equal(plainJson.findings.some((finding: { debt: boolean }) => finding.debt), false);
  assert.ok(full.stdout.includes('::notice title=no-console,file=src/core/old.ts,line=1::writes to the terminal with console.log\n'), 'debt is a notice with --full');
  assert.ok(strict.stdout.includes('::error title=no-console,file=src/core/old.ts,line=1::'), 'an enforced finding of debt is an error with --strict');
  assert.equal(refused.status, 2, 'the function keeps the exit code of the check');
  assert.match(refused.stdout, /^::error title=base-unreachable::the base 'origin\/nope' names no commit here\nnext: /, 'an error of exit 2 is annotated too');

  const escaped = spawnSync(process.execPath, ['.github/lawcheck-annotations.mjs'], {
    cwd: work,
    encoding: 'utf8',
    input: JSON.stringify({ findings: [{ code: 'x,y:z', blocking: true, debt: false, file: 'a,b:c%d\ne.ts', line: 3, message: '50% of line1\r\nline2' }, { code: 'y', blocking: true, debt: false, file: 'whole.ts', message: 'whole file' }] }),
  });
  assert.equal(escaped.stdout, '::error title=x%2Cy%3Az,file=a%2Cb%3Ac%25d%0Ae.ts,line=3::50%25 of line1%0D%0Aline2\n::error title=y,file=whole.ts::whole file\n', 'the characters of a workflow command are escaped, and a finding of a whole file has no line');
}

function olderError(work: string): void {
  const run = spawnSync(process.execPath, ['.github/lawcheck-annotations.mjs'], { cwd: work, encoding: 'utf8', input: JSON.stringify({ schema: 'lawcheck-error/1', errors: [{ code: 'no-git', message: 'git cannot be started' }] }) });
  assert.equal(run.stdout, '::error title=no-git::git cannot be started\n', 'an error of Lawcheck 0.1.0, which has no result, is annotated too');
}

async function codeQuality(work: string, shell: Shell): Promise<void> {
  const job = (parse(example('gitlab-code-quality-job')) as { 'lawcheck-quality': { script: string[]; artifacts: { when: string; reports: { codequality: string } } } })['lawcheck-quality'];
  assert.equal(job.artifacts.when, 'always');
  const run = await shell(job.script.join('\n'), { GITLAB_CI: 'true', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const report = JSON.parse(readFileSync(join(work, job.artifacts.reports.codequality), 'utf8')) as { description: string; check_name: string; fingerprint: string; severity: string; location: { path: string; lines: { begin: number } } }[];
  assert.deepEqual(
    report.map(({ fingerprint, ...rest }) => (assert.match(fingerprint, /^[0-9a-f]{64}$/), rest)),
    [
      { description: 'no-console: writes to the terminal with console.log', check_name: 'no-console', severity: 'critical', location: { path: 'src/core/total.ts', lines: { begin: 2 } } },
      { description: 'no-todo: TODO without an issue number', check_name: 'no-todo', severity: 'minor', location: { path: 'src/core/total.ts', lines: { begin: 3 } } },
    ],
  );
  assert.equal(new Set(report.map((item) => item.fingerprint)).size, report.length, 'every fingerprint is its own');

  const debt = { code: 'no-todo', blocking: false, debt: true, file: 'src/core/old.ts', message: 'TODO without an issue number' };
  const quality = spawnSync(process.execPath, ['scripts/lawcheck-code-quality.mjs'], { cwd: work, encoding: 'utf8', input: JSON.stringify({ findings: [{ ...debt, line: 1 }, { ...debt, line: 2 }, { ...debt, message: 'another' }, debt] }) });
  const entries = JSON.parse(quality.stdout) as { fingerprint: string; severity: string; location: { lines: { begin: number } } }[];
  assert.deepEqual(entries.map((entry) => [entry.severity, entry.location.lines.begin]), [['info', 1], ['info', 2], ['info', 1], ['info', 1]], 'debt is info, and a finding of the whole file is on line 1');
  assert.equal(new Set(entries.map((entry) => entry.fingerprint)).size, 4, 'findings of one rule in one file differ by line and by message');
}

function recipes(): Promise<void> {
  return inTemp(async (dir) => {
    const { work, shell } = recipeRepository(dir);
    await annotations(work, shell);
    olderError(work);
    await codeQuality(work, shell);
  });
}

function lawBelowTop(): Promise<void> {
  return inTemp(async (dir) => {
    const repo = newRepository(dir, { '.gitignore': 'node_modules/\n', 'pkg/.lawcheck/law.yaml': ANNOTATED_LAW, 'pkg/.lawcheck/rules/no-console.mjs': NO_CONSOLE, 'pkg/.lawcheck/rules/no-todo.mjs': NO_TODO });
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, 'pkg/src/core/total.ts', 'console.log(1);\n');
    write(repo, '.github/lawcheck-annotations.mjs', example('annotations-script') + '\n');
    write(repo, 'scripts/lawcheck-code-quality.mjs', example('code-quality-script') + '\n');
    const pkg = join(repo, 'pkg');
    standIn(pkg);
    write(dir, 'step.sh', `set -e\n${example('annotations-step')}\ncheck_and_annotate --base main\n`);
    const step = spawnSync('sh', [join(dir, 'step.sh')], { cwd: pkg, env: { ...GIT_ENV, GITHUB_WORKSPACE: repo }, encoding: 'utf8' });
    assert.equal(step.status, 1, step.stdout + step.stderr);
    assert.ok(step.stdout.startsWith('::error title=no-console,file=pkg/src/core/total.ts,line=1::'), `the step of a law below the top names the file from the top: ${step.stdout}`);
    const json = (await lawcheck(pkg, ['check', '--json', '--base', 'main'])).stdout;
    const quality = spawnSync(process.execPath, [join(repo, 'scripts/lawcheck-code-quality.mjs')], { cwd: pkg, encoding: 'utf8', input: json });
    assert.equal((JSON.parse(quality.stdout) as { location: { path: string } }[])[0]!.location.path, 'pkg/src/core/total.ts', 'the GitLab report names the file from the top');
  });
}

function warningAndDebt(): Promise<void> {
  return inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': ANNOTATED_LAW.replace('rules: [no-console, no-todo]', 'rules: [no-todo]'), '.lawcheck/rules/no-console.mjs': NO_CONSOLE, '.lawcheck/rules/no-todo.mjs': NO_TODO, 'src/core/old.ts': todo('old') });
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, 'src/core/new.ts', todo('added'));
    const plain = await lawcheck(repo, ['check', '--base', 'main']);
    assert.equal(plain.code, 0, 'a warning leaves the exit code at 0');
    assert.match(plain.stdout, /^lawcheck: PASS  1 warning in 1 changed file/);
    assert.ok(plain.stdout.includes('src/core/new.ts:1  warning[no-todo]'), 'the log shows the warning of the change');
    assert.ok(!plain.stdout.includes('old.ts'), 'a plain check prints no debt');
    const full = JSON.parse((await lawcheck(repo, ['check', '--base', 'main', '--full', '--json'])).stdout);
    assert.deepEqual(full.findings.filter((finding: { debt: boolean }) => finding.debt).map((finding: { file: string }) => finding.file), ['src/core/old.ts']);
  });
}

test('S7-13: the recipes of docs/ci-findings.md turn --json into GitHub annotations and a GitLab code quality report, run as written', async () => {
  assert.ok(sections().includes('## Findings in the pull request'));
  assert.ok(page.includes('[Findings in the pull request](ci-findings.md)'), 'the CI page links the page of the recipes');
  assert.equal(sections(findings)[0], '# Findings in the pull request');
  assert.ok(sections(findings).includes('## 1. Annotate on GitHub'));
  assert.ok(sections(findings).includes('## 2. Report code quality on GitLab'));
  for (const what of ['A job that passes prints its warnings in its log, and nowhere else', 'A plain check does not list its debt either', 'Its JSON lists them in `findings` with `debt: true` and counts them in `summary.debt`', 'With `--full` or `--strict`, both also hold the findings of the files outside the change']) assert.ok(findings.includes(what), what);
  // The recipes run in three repositories, each in a folder of its own, so the three run at once.
  const repositories: [what: string, run: () => Promise<void>][] = [['the recipes', recipes], ['a law below the top', lawBelowTop], ['a warning and debt', warningAndDebt]];
  await atOnce(repositories, repositories.length, ([what]) => what, ([, run]) => run());
});

test('test 1033: the code scanning recipe of docs/ci-findings.md writes the SARIF file of every file from the first check, run as written on a pull request and on a push, and uploads it when the check fails too', async () => {
  assert.ok(sections(findings).includes('## 3. Show the findings in GitHub code scanning'));
  const upload = (parse(example('sarif-upload')) as (Step & { if?: string })[])[0]!;
  assert.equal(upload.uses, 'github/codeql-action/upload-sarif@v4');
  assert.equal(upload.if, '${{ !cancelled() }}', 'the step runs after a check that failed with exit 1');
  assert.deepEqual(upload.with, { sarif_file: '${{ runner.temp }}/lawcheck.sarif', category: 'lawcheck' });
  const SARIF = '--sarif "$RUNNER_TEMP/lawcheck.sarif"';
  for (const what of ['add `security-events: write` to `permissions`', `Add \`${SARIF}\` to the check with \`--full\`, and \`--full ${SARIF}\` to the first check with \`--base "$base"\``, 'closes every alert that an upload lacks', 'After exit 2, Lawcheck writes no file', 'GitHub Code Security and `actions: read`']) assert.ok(findings.includes(what), what);
  assert.equal(workflow.permissions.contents, 'read', 'the permission the upload step adds to');

  const check = steps.find((step) => step.run?.includes('lawcheck check') === true)!;
  let full = 0;
  let first = 0;
  const script = check.run!
    .split('\n')
    .map((line) => {
      if (/npx --no-install lawcheck check --full$/.test(line)) return (full++, `${line} ${SARIF}`);
      if (first === 0 && /npx --no-install lawcheck check --base "\$base"$/.test(line)) return (first++, `${line} --full ${SARIF}`);
      return line;
    })
    .join('\n');
  assert.deepEqual([full, first], [1, 1], 'the page names the two lines the workflow holds');
  await inTemp(async (dir) => {
    const work = clone(dir, { '.gitignore': 'node_modules/\n', '.lawcheck/law.yaml': ANNOTATED_LAW, '.lawcheck/rules/no-console.mjs': NO_CONSOLE, '.lawcheck/rules/no-todo.mjs': NO_TODO, 'src/core/old.ts': "export const old = () => console.log('old');\n" });
    standIn(work);
    const runnerTemp = join(dir, 'runner-temp');
    write(runnerTemp, '.keep', '');
    write(dir, 'check.sh', `${script}\n`);
    const results = () =>
      (JSON.parse(readFileSync(join(runnerTemp, 'lawcheck.sarif'), 'utf8')) as { runs: { results: { ruleId: string; level: string; locations: { physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } }[] }[] }[] }).runs[0]!.results.map((result) => [result.ruleId, result.level, result.locations[0]!.physicalLocation.artifactLocation.uri, result.locations[0]!.physicalLocation.region.startLine]);
    const job = (env: NodeJS.ProcessEnv) => spawnSync('sh', ['-e', join(dir, 'check.sh')], { cwd: work, env: { ...GIT_ENV, npm_config_update_notifier: 'false', RUNNER_TEMP: runnerTemp, ...env }, encoding: 'utf8' });
    const OLD = ['no-console', 'warning', 'src/core/old.ts', 1];

    write(work, 'src/core/total.ts', 'export function total(price: number): number {\n  console.log(price);\n  return price;\n}\n');
    const pull = job({ EVENT: 'pull_request', BASE_REF: 'main' });
    assert.equal(pull.status, 1, pull.stdout + pull.stderr);
    assert.deepEqual(results(), [['no-console', 'error', 'src/core/total.ts', 2], OLD], 'a pull request uploads the finding that fails the job, then the debt of the file it leaves alone');

    write(work, 'src/core/total.ts', 'export const total = (price: number): number => price;\n');
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', 'total');
    const before = git(work, 'rev-parse', 'origin/main').trim();
    const push = job({ EVENT: 'push', BEFORE: before });
    assert.equal(push.status, 0, `a push whose change is clean passes, debt or not\n${push.stdout}${push.stderr}`);
    assert.deepEqual(results(), [OLD], 'a push that leaves the file with a finding alone still uploads that finding, so code scanning keeps its alert open');
  });
});

test('S7-16: the CI page says doctor is for a machine, and in a job that reads the committed verdicts doctor fails where check passes', async () => {
  assert.ok(sections().includes('### 4. Run doctor on a machine, not in the job'));
  for (const what of ['`lawcheck doctor` fails with exit 2', 'Run `doctor` on your machine', 'Put it in a job only when that job holds the key and the address']) assert.ok(page.includes(what), what);
  await withFake(async (fake) => {
    await inTemp(async (dir) => {
      const work = clone(dir, { '.lawcheck/law.yaml': REVIEWED_LAW, '.lawcheck/rules/clear-errors.md': REVIEWER_RULE, '.lawcheck/config.yaml': OPENAI_CONFIG });
      write(work, 'src/core/refund.ts', "export function refund(): never {\n  throw new Error('The order is paid out already; open a new order to refund it again.');\n}\n");
      const recorded = await lawcheck(work, ['check', '--review', '--base', 'origin/main'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(recorded.code, 0, recorded.stdout);
      git(work, 'add', '-A');
      git(work, 'commit', '-q', '-m', 'refund');
      const job = { CI: 'true' };
      const check = await lawcheck(work, ['check', '--base', 'origin/main'], job);
      assert.deepEqual([check.code, check.stdout.split('\n')[0]], [0, 'lawcheck: PASS  3 changed files (against origin/main)'], 'the job passes on the committed verdicts');
      const doctor = await lawcheck(work, ['doctor', '--base', 'origin/main'], job);
      assert.equal(doctor.code, 2, 'doctor fails in the same job');
      const shown = example('doctor-in-ci').split('\n');
      const lines = doctor.stdout.split('\n');
      const at = lines.indexOf(shown[0]!);
      assert.ok(at >= 0 && lines[at + 1] === shown[1], doctor.stdout);
    });
  });
});

test('S7-14: the CI page says a missing review fails only a changed file, and a check of a change that leaves the bound files alone passes with none', async () => {
  assert.ok(page.includes('A file that the change leaves alone is not asked about'));
  await withR(async (r) => {
    const untouched = await lawcheck(r, ['check', '--base', 'main']);
    assert.equal(untouched.stdout, 'lawcheck: PASS  nothing changed against main\n');
    write(r, 'README.md', '# changed\n');
    const elsewhere = await lawcheck(r, ['check', '--base', 'main']);
    assert.ok(!elsewhere.stdout.includes('not-reviewed'), elsewhere.stdout);
    append(r, 'src/core/tax.ts', '// changed\n');
    const bound = await lawcheck(r, ['check', '--base', 'main']);
    assert.ok(findingLines(bound.stdout).includes('src/core/tax.ts  error[not-reviewed]  clear-errors has no verdict for this content'), bound.stdout);
    assert.ok(!bound.stdout.includes('src/core/price.ts  error[not-reviewed]'), bound.stdout);
  });
});

test('test 2238: the step of docs/ci-findings.md prints one result for each rule, keeps it in a file and keeps the exit code of the check', async () => {
  assert.ok(sections(findings).includes('## 4. Keep a result for each rule'));
  const [step, keep] = parse(example('tap-steps')) as (Step & { if?: string; shell?: string })[];
  assert.deepEqual([step!.if, step!.shell, keep!.if], ['${{ !cancelled() }}', 'bash', '${{ !cancelled() }}']);
  assert.equal(keep!.uses, 'actions/upload-artifact@v4');
  assert.deepEqual(keep!.with, { name: 'lawcheck-tap', path: '${{ runner.temp }}/lawcheck.tap' });
  await inTemp(async (dir) => {
    const work = clone(dir, { '.gitignore': 'node_modules/\n', '.lawcheck/law.yaml': ANNOTATED_LAW, '.lawcheck/rules/no-console.mjs': NO_CONSOLE, '.lawcheck/rules/no-todo.mjs': NO_TODO });
    standIn(work);
    write(work, 'src/core/total.ts', 'console.log(1);\n');
    write(dir, 'runner-temp/.keep', '');
    write(dir, 'step.sh', `${step!.run}\n`);
    // GitHub runs a step of shell: bash so.
    const run = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], { cwd: work, env: { ...GIT_ENV, npm_config_update_notifier: 'false', RUNNER_TEMP: join(dir, 'runner-temp'), GITHUB_BASE_REF: 'main', GITHUB_ACTIONS: 'true' }, encoding: 'utf8' });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /^TAP version 14\n1\.\.8\nnot ok 1 - no-console\n/);
    assert.equal(readFileSync(join(dir, 'runner-temp', 'lawcheck.tap'), 'utf8'), run.stdout);
  });
});
