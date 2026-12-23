import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { example } from '../harness/examples.ts';
import { openai, withFake } from './fake-reviewer.ts';
import { atOnce, git, GIT_ENV, inTemp, lawcheck, newRepository, NO_CONSOLE, NO_TODO, pathWith, write } from './helpers.ts';
import { ANNOTATED_LAW, OPENAI_CONFIG, REVIEWED_LAW, REVIEWER_RULE, clone, page, quickNpx, runs, sections, standIn, steps, workflow } from './ci-docs-bench.ts';

const starts = runs.flatMap((run) => run.split('\n').filter((line) => /\blawcheck check\b/.test(line)));

test('test 305: S7-1, the workflow of docs/ci.md installs the project with a command that works without a lockfile, and says how Lawcheck is installed', () => {
  assert.ok(!runs.some((run) => /\bnpm ci\b/.test(run)), 'npm ci fails in a project with no package-lock.json');
  assert.ok(!steps.some((step) => step.with?.cache !== undefined), 'cache: npm needs a lockfile');
  assert.ok(runs.includes('npm install'), 'the install step is npm install');
  assert.ok(page.includes('$ npm install --save-dev lawcheck'), 'the page gives the command that adds Lawcheck');
  assert.ok(starts.length > 0);
  for (const line of starts) assert.match(line, /npx --no-install lawcheck /, `${line}: npx without --no-install downloads a tool on every run`);
  assert.equal(example('ci-install-pnpm'), 'pnpm install --frozen-lockfile');
  assert.equal(example('ci-install-yarn'), 'yarn install --frozen-lockfile');
});

test('test 305: S7-4, the workflow of docs/ci.md runs on a pull request, a merge queue and a push to main, and every check names a base or is --full', () => {
  assert.deepEqual(Object.keys(workflow.on).sort(), ['merge_group', 'pull_request', 'push']);
  assert.deepEqual(workflow.on.push, { branches: ['main'] });
  for (const line of starts) {
    assert.match(line, / check (--base "\$base"( --law-from "\$base")?|--full)$/, `${line}: a check with no base fails a CI job`);
    assert.ok(!line.includes('github.base_ref'), `${line}: github.base_ref is empty on a push`);
  }
  const check = steps.find((step) => step.run?.includes('lawcheck check') === true)!;
  for (const name of ['EVENT', 'BASE_REF', 'MERGE_BASE', 'BEFORE']) assert.ok(check.env?.[name] !== undefined, name);
  assert.match(check.run!, /HEAD\^/, 'a push whose "before" commit is gone falls back to the parent');
  assert.match(check.run!, /check --full/, 'a root commit falls back to --full');
});

test('test 305: S7-4, R-12, the checkout keeps the history and not the token', () => {
  const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'))!;
  assert.equal(checkout.with?.['fetch-depth'], 0);
  assert.equal(checkout.with?.['persist-credentials'], false);
  assert.equal(workflow.permissions.contents, 'read');
});

test('test 305: S7-3, the workflow checks again with the law of the base on every event and says so, and the page says what that does not hold', () => {
  const check = steps.find((step) => step.run?.includes('lawcheck check') === true)!;
  assert.match(check.run!, /git cat-file -e "\$base:\.\/\.lawcheck\/law\.yaml"/, 'a law below the top of the repository is found with ./');
  assert.match(check.run!, /lawcheck check --base "\$base" --law-from "\$base"$/m, 'the second check reads the law of the base from git');
  assert.ok(!/git (checkout|ls-tree)|rm -rf/.test(check.run!), 'the second check changes nothing in the checkout');
  assert.ok(!check.run!.includes('!= push'), 'a direct push is checked twice as well');
  assert.match(check.run!, /echo "Checking again with the law of \$base"/);
  assert.equal(starts.filter((line) => line.includes('check --base "$base"')).length, 2);
  assert.match(page, /## A change to the law/);
  for (const what of ['`.github/workflows/`', '`package.json`', 'the lockfile', 'every file a rule imports or reads', '`working-directory:', 'pull_request_target', 'force-push is judged by its last commit', "Keep a rule's helpers and settings under `.lawcheck/rules/`"]) assert.ok(page.includes(what), what);
  assert.ok(!page.includes('has to pass both'), 'the page no longer says a pull request has to pass both laws');
});

test('test 1410: the three choices of docs/ci.md for the law that judges a change, run as written in the step of the workflow, catch and miss what the page says, and the agent pages ask the user which one', async () => {
  const check = steps.find((step) => step.run?.includes('lawcheck check') === true)!.run!.trimEnd().split('\n');
  const head = check.slice(0, -5);
  assert.equal(check.at(-5), 'npx --no-install lawcheck check --base "$base"', 'the last five lines of the step are the two checks');
  assert.ok(head.every((line) => !line.includes('--base')), 'no other line of the step checks the change');
  const choices = { own: [...head, example('ci-law-own')], base: [...head, example('ci-law-base')], both: check };
  for (const what of ['Your team chooses one of three', 'asks you which first', 'The last five lines of the step `Check the change` run both checks', "**The change's own law** catches", "**The base's law** catches", '**Both laws**, the workflow as written,', 'the check of the fix too']) assert.ok(page.includes(what), what);
  const section = page.slice(page.indexOf('### 5. Give the base on another CI service'), page.indexOf('### 6. Give the base on GitLab CI'));
  for (const what of ['`--base` chooses which files are the change, and `--law-from` [which law judges them]', '`--law-from` has no default', '`LAWCHECK_BASE`', '`origin/HEAD`']) assert.ok(section.includes(what), what);
  const commands = readFileSync(new URL('../../docs/commands.md', import.meta.url), 'utf8');
  for (const what of ['`--base` chooses which files are the change, and [`--law-from`](#law-from-ref) chooses which law judges them', 'It has a default: without the flag, Lawcheck takes `LAWCHECK_BASE`', '`--law-from` has no default']) assert.ok(commands.includes(what), what);
  const setup = readFileSync(new URL('../../docs/agent-setup.md', import.meta.url), 'utf8');
  for (const what of ["ask the user which law judges a change in CI: the change's own law, the law of the base, or both", 'The choice is the user\'s, so take none by default', '(ci.md#the-law-that-judges-a-change)']) assert.ok(setup.includes(what), what);

  const NO_RULE = ANNOTATED_LAW.replace('rules: [no-console, no-todo]', 'rules: []');
  const NO_TODO_RULE = ANNOTATED_LAW.replace('rules: [no-console, no-todo]', 'rules: [no-console]');
  const TIGHTER = ANNOTATED_LAW.replace('    status: advisory\n', '');
  const rules = { '.gitignore': 'node_modules/\n', '.lawcheck/rules/no-console.mjs': NO_CONSOLE, '.lawcheck/rules/no-todo.mjs': NO_TODO };
  const call = "export const total = () => console.log('total');\n";
  type Choice = keyof typeof choices;
  const cases: [what: string, lawOfBase: string | null, change: Record<string, string>, expected: Record<Choice, number>][] = [
    ['a change that loosens the law and breaks it', ANNOTATED_LAW, { '.lawcheck/law.yaml': NO_RULE, 'src/core/total.ts': call }, { own: 0, base: 1, both: 1 }],
    ['a change that tightens a rule and breaks it', ANNOTATED_LAW, { '.lawcheck/law.yaml': TIGHTER, 'src/core/total.ts': 'export const total = 1; // TODO tidy\n' }, { own: 1, base: 0, both: 1 }],
    ['a change that adds a rule and breaks it', NO_TODO_RULE.replace('rules: [no-console]', 'rules: []'), { '.lawcheck/law.yaml': NO_TODO_RULE, 'src/core/total.ts': call }, { own: 1, base: 0, both: 1 }],
    ['a change that breaks the law file', ANNOTATED_LAW, { '.lawcheck/law.yaml': 'types: [broken\n' }, { own: 2, base: 0, both: 2 }],
    ['a change that breaks a rule file the check runs', ANNOTATED_LAW, { '.lawcheck/rules/no-console.mjs': 'export async function check( {\n', 'src/core/total.ts': call }, { own: 2, base: 1, both: 2 }],
    ['a change that breaks a rule file and nothing it binds', ANNOTATED_LAW, { '.lawcheck/rules/no-console.mjs': 'export async function check( {\n' }, { own: 0, base: 0, both: 0 }],
    ['the pull request that adds the law', null, { '.lawcheck/law.yaml': ANNOTATED_LAW, 'src/core/total.ts': call }, { own: 1, base: 1, both: 1 }],
  ];
  await atOnce(cases, cases.length, ([what]) => what, ([what, lawOfBase, change, expected]) => inTemp(async (dir) => {
    const work = clone(dir, lawOfBase === null ? { '.gitignore': 'node_modules/\n' } : { ...rules, '.lawcheck/law.yaml': lawOfBase });
    standIn(work);
    if (lawOfBase === null) for (const [path, text] of Object.entries(rules)) write(work, path, text);
    for (const [path, text] of Object.entries(change)) write(work, path, text);
    for (const [name, lines] of Object.entries(choices)) write(dir, `${name}.sh`, `${lines.join('\n')}\n`);
    // The jobs of the first case start Lawcheck through the real npx. Loading npm in each of the others would take a third of the time of the test and show nothing more.
    const PATH = what === cases[0]![0] ? pathWith() : pathWith(quickNpx(dir));
    const job = (choice: Choice, env: NodeJS.ProcessEnv): Promise<{ status: number | string | null; stdout: string; stderr: string }> =>
      new Promise((done) => execFile('sh', ['-e', join(dir, `${choice}.sh`)], { cwd: work, env: { ...GIT_ENV, PATH, npm_config_update_notifier: 'false', CI: 'true', ...env }, encoding: 'utf8' }, (error, stdout, stderr) => done({ status: error === null ? 0 : (error.code ?? null), stdout, stderr })));
    for (const choice of Object.keys(choices) as Choice[]) {
      const run = await job(choice, { EVENT: 'pull_request', BASE_REF: 'main' });
      assert.equal(run.status, expected[choice], `${what}, ${choice}\n${run.stdout}${run.stderr}`);
    }
    if (what === 'a change that tightens a rule and breaks it') {
      const before = git(work, 'rev-parse', 'HEAD').trim();
      git(work, 'add', '-A');
      git(work, 'commit', '-q', '-m', 'tighten');
      assert.equal((await job('base', { EVENT: 'push', BEFORE: before })).status, 0, 'the push of that change to main passes by the law before it');
    }
    if (what === 'a change that breaks the law file') {
      git(work, 'add', '-A');
      git(work, 'commit', '-q', '-m', 'broken');
      git(work, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      write(work, '.lawcheck/law.yaml', ANNOTATED_LAW);
      const fix = await job('base', { EVENT: 'pull_request', BASE_REF: 'main' });
      assert.equal(fix.status, 2, `the fix of a merged broken law fails by the base's law\n${fix.stdout}`);
      assert.match(fix.stdout, /error\[law-invalid\]/);
    }
  }));
});

test('S7-2: S7-11, the hooks of docs/ci.md start Lawcheck through npx, name a base that exists in a clone, and never ask the reviewer', () => {
  for (const id of ['pre-commit-hook', 'pre-push-hook']) {
    const text = example(id);
    assert.ok(text.startsWith('#!/bin/sh\n'), id);
    assert.ok(text.includes('npx --no-install lawcheck check --base origin/main'), id);
    assert.ok(!text.includes('--review'), id);
    assert.ok(!/^exec lawcheck/m.test(text), `${id}: no lawcheck is on the PATH when it is a dev dependency`);
  }
  assert.ok(example('pre-push-hook').includes('while read -r local_ref local_sha remote_ref remote_sha'), 'a pre-push hook reads the refs git gives it');
  assert.ok(!example('pre-push-hook').includes('refs/heads/'), 'every ref but a tag is judged, HEAD included');
  for (const what of ['core.hooksPath', 'never passes `--review`', 'never the index', 'no flag for the index, and refuses `--staged`', 'To catch a loosened law', '`--law-from origin/main`', '`origin/main`', 'not of the commits pushed']) assert.ok(page.includes(what), what);
});

test('S7-4: the page names the managers, the floors and the refusal of a plain check with no base in CI, and the code does what it says (report S8)', async () => {
  for (const what of ['Yarn 4 (`nodeLinker: node-modules` or `pnpm`)', 'Bun beside Node', "not with Yarn Plug'n'Play", 'Node 24 and git 2.34 or later', 'a command refuses in its first line', '`yarn install --immutable`', '`persist-credentials: false`', '`base-unreachable`', '`LAWCHECK_BASE`', '`--full`']) assert.ok(page.includes(what), what);
  const change = readFileSync(new URL('../../docs/change.md', import.meta.url), 'utf8');
  for (const what of ['a check on a machine counts every file as changed', 'In a CI job, a [check of the change](concepts.md#check-of-the-change) with no base stops with `base-unreachable`, with `--review` too', 'checks the change a second time with the law of the base']) assert.ok(change.includes(what), what);
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { 'src/price.ts': 'export const price = 1;\n', '.lawcheck/law.yaml': 'lawcheck: 0.1.0\n\ntypes:\n  source:\n    about: Everything that ships.\n    paths: ["src/**/*.ts"]\n' });
    const machine = await lawcheck(repo, ['check']);
    assert.match(machine.stdout, /\(no base: every file counts as changed\)/, 'outside CI the first line says it');
    for (const env of [{ CI: 'true' }, { GITHUB_ACTIONS: 'true' }, { GITLAB_CI: 'true' }, { TF_BUILD: 'True' }]) {
      const job = await lawcheck(repo, ['check'], env);
      assert.equal(job.code, 2, JSON.stringify(env));
      assert.match(job.stdout, /error\[base-unreachable\]  no base in this CI job/);
      for (const way of ['--base', 'LAWCHECK_BASE', '--full']) assert.ok(job.stdout.includes(way), way);
    }
    for (const off of ['false', 'no']) {
      const job = await lawcheck(repo, ['check'], { CI: off, GITHUB_ACTIONS: 'true' });
      assert.match(job.stdout, /\(no base: every file counts as changed\)/, `CI=${off} turns it off`);
    }
    const full = await lawcheck(repo, ['check', '--full'], { CI: 'true' });
    assert.ok(!full.stdout.includes('base-unreachable'), '--full needs no base');
  });
});

const REFUSE = "export function refund(): never {\n  throw new Error('failed');\n}\n";

const OPEN_LAW = 'lawcheck: 0.1.0\n\nrules:\n  no-console:\n    why: Only the command layer writes to the terminal.\n\ntypes:\n  library:\n    paths: ["src/core/**"]\n    rules: []\n';

const CLOSED_LAW = OPEN_LAW.replace('rules: []', 'rules: [no-console]');

test('test 1411: the hooks of docs/ci.md, with the second check the page says to add, run every line, and either check alone stops the commit or the push', async () => {
  const second = 'npx --no-install lawcheck check --base origin/main --law-from origin/main';
  const commitHook = example('pre-commit-hook');
  const pushHook = example('pre-push-hook');
  const pushed = `refs/heads/work ${'1'.repeat(40)} refs/heads/work ${'0'.repeat(40)}\n`;
  const hooks: [name: string, text: string, input: string][] = [
    ['pre-commit', `${commitHook}\n${second}`, ''],
    ['pre-push', pushHook.replace(/\ndone$/, `\n  ${second} || exit 1\ndone`), pushed],
  ];
  const cases: [what: string, lawOfBase: string, lawOfBranch: string, printed: number][] = [
    ['the branch takes the rule off, so the added check alone fails', CLOSED_LAW, OPEN_LAW, 0],
    ['the branch adds the rule, so the printed check alone fails', OPEN_LAW, CLOSED_LAW, 1],
  ];
  await atOnce(cases, cases.length, ([what]) => what, ([what, lawOfBase, lawOfBranch, printed]) => inTemp(async (dir) => {
    const work = clone(dir, { '.gitignore': 'node_modules/\n', '.lawcheck/law.yaml': lawOfBase, '.lawcheck/rules/no-console.mjs': NO_CONSOLE });
    standIn(work);
    write(work, '.lawcheck/law.yaml', lawOfBranch);
    write(work, 'src/core/total.ts', "console.log('total');\n");
    const run = (name: string, text: string, input: string): { status: number | null; output: string } => {
      write(work, `.githooks/${name}`, `${text}\n`);
      const ran = spawnSync('sh', [`.githooks/${name}`], { cwd: work, env: { ...GIT_ENV, npm_config_update_notifier: 'false' }, input, encoding: 'utf8' });
      return { status: ran.status, output: `${ran.stdout}${ran.stderr}` };
    };
    const alone = run('pre-commit', commitHook, '');
    assert.equal(alone.status, printed, `${what}: the printed hook\n${alone.output}`);
    for (const [name, text, input] of hooks) {
      const both = run(name, text, input);
      assert.equal(both.status, 1, `${what}: ${name} with both checks\n${both.output}`);
      assert.match(both.output, /error\[no-console\]/, `${what}: ${name}`);
    }
  }));
  assert.ok(page.includes('add a second line with `--law-from origin/main`.'), 'the page still tells the reader to add the line');
});

test('S7-9: the CI page covers the pull request of a fork: no secret, no pull_request_target, a contributor with no reviewer, and the verdicts that CI trusts; and a job with no key does what the page says', async () => {
  assert.ok(sections().includes('## Pull requests from a fork'));
  assert.ok(sections().includes('### A contributor with no reviewer'));
  assert.ok(sections().includes('### The job trusts the verdicts'));
  for (const what of ['read-only token and no secrets', 'Keep the workflow on `pull_request`', 'The event `pull_request_target` runs in the base repository with its secrets', 'fails with `not-reviewed`', 'A maintainer then records the reviews', 'lets maintainers edit the pull request', 'whoever wrote it and whether a reviewer was asked', 'CI therefore trusts the author of the pull request on reviews']) assert.ok(page.includes(what), what);
  await inTemp(async (dir) => {
    const repo = newRepository(dir, { '.lawcheck/law.yaml': REVIEWED_LAW, '.lawcheck/rules/clear-errors.md': REVIEWER_RULE });
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, 'src/core/refund.ts', REFUSE);
    const noKey = { CI: 'true', GITHUB_ACTIONS: 'true', GITHUB_BASE_REF: 'main' };
    const job = await lawcheck(repo, ['check', '--base', 'main'], noKey);
    assert.equal(job.code, 1);
    assert.match(job.stdout, /error\[not-reviewed\]  clear-errors has no verdict for this content/, 'the job of a fork fails with not-reviewed');
    const contributor = await lawcheck(repo, ['check', '--review', '--base', 'main'], noKey);
    assert.equal(contributor.code, 2);
    assert.match(contributor.stdout, /error\[reviewer-not-configured\]/, 'a contributor with no reviewer cannot record it');
  });
  await withFake(async (fake) => {
    await inTemp(async (dir) => {
      const files = { '.lawcheck/law.yaml': REVIEWED_LAW, '.lawcheck/rules/clear-errors.md': REVIEWER_RULE, '.lawcheck/config.yaml': OPENAI_CONFIG };
      fake.respond = () => openai('{"verdict": "pass", "findings": []}');
      const author = clone(join(dir, 'author'), files);
      write(author, 'src/core/refund.ts', REFUSE);
      const own = await lawcheck(author, ['check', '--review', '--base', 'origin/main'], { LAWCHECK_REVIEWER_ENDPOINT: fake.url });
      assert.equal(own.code, 0, 'a reviewer of the contributor, which passes every file');
      const copy = clone(join(dir, 'copy'), files);
      write(copy, 'src/core/refund.ts', REFUSE);
      write(copy, '.lawcheck/verdicts', readFileSync(join(author, '.lawcheck/verdicts'), 'utf8'));
      const job = await lawcheck(copy, ['check', '--base', 'origin/main'], { CI: 'true' });
      assert.deepEqual([job.code, job.stdout.split('\n')[0]], [0, 'lawcheck: PASS  2 changed files (against origin/main)'], 'a line of the verdicts file passes, from whichever reviewer or hand it came');
    });
  });
});
