import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { COMMIT_GROUPS, EMPTY_GROUPS, groupDirs, nightly, NIGHTLY_GROUPS, ROOT, setFiles } from '../harness/sets.ts';
import { PLATFORM_SKIPS } from '../harness/skips.ts';
import { continueOnErrorProblems } from '../harness/workflows.ts';
import { judgeRun } from '../harness/reporter.ts';
import { paperProblems } from '../release/papers.ts';
import { parts, type Part } from '../release/parts.ts';

type Job = { 'continue-on-error'?: unknown; strategy?: { matrix?: { group?: string[]; os?: string[] | string; include?: Record<string, unknown>[] } }; steps?: { name?: string; uses?: string; run?: string; if?: string; 'continue-on-error'?: unknown }[]; needs?: string | string[]; name?: string; if?: string; 'runs-on'?: string };
type Workflow = { jobs: Record<string, Job> };

const WORKFLOWS = join(ROOT, '.github', 'workflows');
const WORKFLOW_FILES = readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name)).sort();
const read = (name: string): Workflow => parse(readFileSync(join(WORKFLOWS, name), 'utf8')) as Workflow;

function named(workflow: Workflow): string[] {
  return Object.values(workflow.jobs).flatMap((job) => {
    const runs = (job.steps ?? []).flatMap((step) => [...(step.run ?? '').matchAll(/--group (\$\{\{[^}]*\}\}|[a-z]+)/g)]);
    return [...new Set(runs.map((m) => m[1]!).filter((group) => !group.startsWith('$')))];
  });
}

function commitProblems(ci: Workflow, groups: string[]): string[] {
  const problems: string[] = [];
  const whole = Object.values(ci.jobs).some((job) => (job.steps ?? []).some((step) => /npm run test:shard\b|npm test(?!\S)(?![^\n]*--group)/.test(step.run ?? '')));
  const run = whole ? [...groups, ...named(ci)] : named(ci);
  for (const group of groups) if (!run.includes(group)) problems.push(`ci.yml: no job runs commit group ${group}`);
  for (const group of new Set(run)) if (!groups.includes(group)) problems.push(`ci.yml: group ${group} is not a commit group of tests/harness/sets.ts`);
  return problems;
}

// Files the release gate runs in several parts: each git has a machine of its own, and the longest limits too. tests/contract/release-gate.test.ts holds how those parts share the file.
const SPLIT = ['tests/environments/git.nightly.test.ts', 'tests/limits/large.nightly.test.ts'];

function nightlyProblems(all: Part[], groups: string[], empty: string[] = []): string[] {
  const files = (group: string): string[] => setFiles('nightly', groupDirs('nightly', group) ?? []);
  const longer = all.filter((part) => part.job !== 'commit' && part.os === 'ubuntu-latest');
  const problems = groups.filter((group) => !empty.includes(group) && files(group).length === 0).map((group) => `nightly group ${group} holds no test, and tests/harness/sets.ts does not declare it empty`);
  for (const file of groups.flatMap(files)) {
    const times = longer.filter((part) => part.files?.includes(file)).length;
    if (times === 0) problems.push(`${file} runs in no part of the release gate`);
    if (times > 1 && !SPLIT.includes(file)) problems.push(`${file} runs in ${times} parts of the release gate`);
  }
  return problems;
}

test('question 95: the commit matrix of ci.yml and its other jobs run every commit group of tests/harness/sets.ts, and no other', () => {
  assert.deepEqual(commitProblems(read('ci.yml'), Object.keys(COMMIT_GROUPS)), []);
});

test('question 95: the release gate runs every file of the nightly set on Linux, and none twice', () => {
  assert.deepEqual(nightlyProblems(parts(), Object.keys(NIGHTLY_GROUPS), EMPTY_GROUPS.nightly), []);
  assert.ok(Object.keys(NIGHTLY_GROUPS).some((group) => !EMPTY_GROUPS.nightly.includes(group)));
});

test('question 95: a group added to tests/harness/sets.ts and to no workflow is named, in each set (control)', () => {
  const named = { jobs: { a: { steps: [{ run: 'npm test -- --group core' }] } } };
  assert.deepEqual(commitProblems(named, ['core', 'planted']), ['ci.yml: no job runs commit group planted']);
  assert.deepEqual(nightlyProblems(parts(), [...Object.keys(NIGHTLY_GROUPS), 'planted'], EMPTY_GROUPS.nightly), ['nightly group planted holds no test, and tests/harness/sets.ts does not declare it empty']);
  const faults = parts().filter((part) => part.job === 'sabotage');
  assert.deepEqual(nightlyProblems(parts().filter((part) => part.job !== 'sabotage'), ['sabotage']), ['tests/sabotage/sabotage.nightly.test.ts runs in no part of the release gate']);
  assert.deepEqual(nightlyProblems([...parts(), ...faults], ['sabotage']), ['tests/sabotage/sabotage.nightly.test.ts runs in 2 parts of the release gate']);
  assert.deepEqual(commitProblems(named, ['inputs']), ['ci.yml: no job runs commit group inputs', 'ci.yml: group core is not a commit group of tests/harness/sets.ts']);
});

const SYSTEM_OF: Record<string, string> = { 'ubuntu-latest': 'linux', 'windows-latest': 'win32', 'macos-latest': 'darwin' };
const systemsOf = (all: Part[], file: string): string[] => all.filter((part) => part.files?.includes(file)).map((part) => SYSTEM_OF[part.os]!).sort();

test('R-70: the release gate runs the shipped deadlines and the rule limit on Linux, Windows and macOS', () => {
  const deadlines = setFiles('nightly', groupDirs('nightly', 'deadlines')!);
  assert.ok(deadlines.length > 0);
  for (const file of deadlines) assert.deepEqual(systemsOf(parts(), file), ['darwin', 'linux', 'win32'], file);
});

// The parts of nightly files that PLATFORM_SKIPS skips on Windows or macOS, where the release gate does not run the file on that system, so the entry never applies.
const unreadNightlySkips = (all: Part[]): string[] =>
  PLATFORM_SKIPS.filter((skip) => nightly(skip.file) && (skip.platform === 'win32' || skip.platform === 'darwin') && !systemsOf(all, skip.file).includes(skip.platform)).map((skip) => `${skip.file} > ${skip.test}: ${skip.part} on ${skip.platform}`);

test('question 95: a nightly file with a part skipped on Windows or macOS runs on that system in the nightly, so the skip applies there', () => {
  assert.ok(PLATFORM_SKIPS.some((skip) => nightly(skip.file) && skip.platform === 'win32'));
  assert.deepEqual(unreadNightlySkips(parts()), []);
});

test('question 95: a nightly file skipped in part on Windows whose group runs on Linux alone is named (control)', () => {
  const linux = parts().filter((part) => part.os === 'ubuntu-latest');
  assert.deepEqual(unreadNightlySkips(linux), ['tests/deadlines/hook-deadlines.nightly.test.ts > test 163: the deadline, and a hook that is stopped, at the deadlines the plugin ships: a hook stopped by SIGTERM on win32']);
});

// What decides the bytes of .grammars: the pinned packages, the script that builds and checks them, and the licenses it copies.
const GRAMMAR_INPUTS = ['package-lock.json', 'scripts/grammars.ts', 'scripts/grammar-licenses.txt'];

function grammarKeys(workflows: Record<string, Workflow>): string[] {
  const key = `grammars-\${{ hashFiles(${GRAMMAR_INPUTS.map((f) => `'${f}'`).join(', ')}) }}`;
  const steps = Object.entries(workflows).flatMap(([file, workflow]) => Object.entries(workflow.jobs).flatMap(([name, job]) => ((job.steps ?? []) as { uses?: string; with?: { path?: string; key?: string } }[]).map((step) => ({ where: `${file} ${name}`, step }))));
  return steps
    .filter(({ step }) => step.uses?.startsWith('actions/cache') && step.with?.path === '.grammars' && step.with.key !== key)
    .map(({ where, step }) => `${where}: the grammar cache is keyed by ${step.with!.key}`);
}

test('question 95: every grammar cache is keyed by every file that decides the bytes of .grammars', () => {
  assert.deepEqual(grammarKeys(Object.fromEntries(WORKFLOW_FILES.map((name) => [name, read(name)]))), []);
});

test('question 95: no job or step of any workflow file carries continue-on-error, as a red there must stop the required check and the release', () => {
  assert.ok(WORKFLOW_FILES.length > 0);
  for (const file of WORKFLOW_FILES) assert.deepEqual(continueOnErrorProblems(file, read(file).jobs), [], file);
});

test('question 95: continue-on-error on any job or step of any workflow file is refused, and a literal false is not (control)', () => {
  const reds = (file: string, what: string) => `${file}: ${what} has continue-on-error, so GitHub reports its red as a success`;
  for (const file of WORKFLOW_FILES) {
    const on = (edit: (workflow: Workflow) => void): string[] => { const workflow = read(file); edit(workflow); return continueOnErrorProblems(file, workflow.jobs); };
    const jobs = Object.entries(read(file).jobs);
    assert.ok(jobs.length > 0, file);
    for (const [name, job] of jobs) {
      assert.deepEqual(on((w) => { w.jobs[name]!['continue-on-error'] = true; }), [reds(file, name)], `${file} ${name}`);
      assert.deepEqual(on((w) => { w.jobs[name]!['continue-on-error'] = false; }), [], `${file} ${name} with false`);
      (job.steps ?? []).forEach((step, i) => {
        const what = `step ${i + 1} of ${name} (${step.name ?? step.uses ?? step.run ?? 'unnamed'})`;
        assert.deepEqual(on((w) => { w.jobs[name]!.steps![i]!['continue-on-error'] = true; }), [reds(file, what)], `${file} ${what}`);
        assert.deepEqual(on((w) => { w.jobs[name]!.steps![i]!['continue-on-error'] = '${{ matrix.node != \'24\' }}'; }), [reds(file, what)], `${file} ${what} with an expression`);
      });
    }
  }
});

function runner(only: string, ...args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_ONLY: only, LAWCHECK_RECORD: '' };
  // Under node --test this process carries NODE_TEST_CONTEXT, which makes a nested node --test report to its parent instead of printing.
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, [join(ROOT, 'tests', 'run.ts'), 'commit', ...args], { cwd: ROOT, encoding: 'utf8', env });
}

const SELF = 'tests/contract/ci-groups.test.ts';

test('test 1429: LAWCHECK_ONLY narrows a run to the chosen tests among those the step runs, and refuses a test that no file holds', () => {
  const one = runner('test 1431', SELF);
  assert.equal(one.status, 0, one.stdout + one.stderr);
  assert.match(one.stdout, /LAWCHECK_ONLY narrows this run to test 1431/);
  assert.match(one.stdout, /ran 1 test files, 1 tests: 1 passed, 0 failed/);
  const own = runner('test 1431,test 1430', SELF, 'test 1431');
  assert.equal(own.status, 0, own.stdout + own.stderr);
  assert.match(own.stdout, /ran 1 test files, 1 tests: 1 passed, 0 failed/);
  for (const args of [['tests/contract/starts.test.ts'], [SELF, '--skip', 'test 1431'], [SELF, 'test 1430']]) {
    const none = runner('test 1431', ...args);
    assert.equal(none.status, 0, `${args.join(' ')}: ${none.stdout}${none.stderr}`);
    assert.match(none.stdout, /none of the chosen tests is in this part of the run, 0 tests\n$/, args.join(' '));
  }
  // Built here, because a file counts as holding any id it quotes.
  const absent = ['test', '99999'].join(' ');
  for (const [only, message] of [[absent, /no test file holds a test named/], ['test 1431,limits', /'limits', which is not a test id/]] as const) {
    const refused = runner(only, SELF);
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.match(refused.stderr, message);
  }
});

test('test 1430: a part of a run in which one of its chosen tests did not run is red and names it', async (t) => {
  // In a whole run this variable is set for every test file, and judgeRun then holds the made-up run below to the run-time tie, which no such run can meet.
  const tie = process.env.LAWCHECK_TIE;
  delete process.env.LAWCHECK_TIE;
  t.after(() => {
    if (tie !== undefined) process.env.LAWCHECK_TIE = tie;
  });
  const ran = async function* () {
    yield { type: 'test:pass', data: { name: 'tests 1431 and 1500: two numbers in one name', nesting: 0, file: join(ROOT, SELF) } };
  };
  const judged = (chosen?: string[]) => judgeRun(ran(), { system: 'linux', started: null, target: 0, chosen });
  assert.equal((await judged(['test 1431', 'test 1500'])).red, false);
  const missing = await judged(['test 1431', 'test 1428']);
  assert.equal(missing.red, true);
  assert.match(missing.text, /a chosen test did not run[^\n]*\ngot      no test named test 1428 ran/);
  assert.equal((await judged()).red, false);
  // This call quotes an id that no test of this file is named by, so the file counts as holding it, and only the reporter of the run can tell.
  const quoted = runner('test 163', SELF);
  assert.equal(quoted.status, 1, quoted.stdout + quoted.stderr);
  assert.match(quoted.stdout, /got      no test named test 163 ran/);
});

test('test 1431: the tests a narrowed run starts do not see the list it chose, so what they run or judge themselves is not held to it', () => {
  assert.deepEqual(Object.keys(process.env).filter((name) => name === 'LAWCHECK_ONLY' || /\btests? 1431\b/.test(process.env[name]!)), []);
});

test('test 1502: test 1430 passes in the process of a whole run, where the runner turns the run-time tie of the reporter on', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_SPEED: 'commit', LAWCHECK_TIE: '1', LAWCHECK_STARTED: '' };
  delete env.NODE_TEST_CONTEXT;
  const harness = pathToFileURL(join(ROOT, 'tests', 'harness', 'tool.ts')).href;
  const run = spawnSync(process.execPath, ['--test', `--import=${harness}`, '--test-reporter=tap', '--test-name-pattern=/^test 1430:/', SELF], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^# pass 1$/m);
});

// The marketplace names the plugin by the tag of a release, and claude plugin validate accepts a tag that does not exist.
const ASKED = [`REF=$(jq -r '.plugins[] | select(.name == "lawcheck").source | .ref? // "no tag"' .claude-plugin/marketplace.json)`, 'if ! git ls-remote --exit-code origin "refs/tags/${REF}"; then'].join('\n');
const TAG_STEP = 'The release that the marketplace names has its tag';

function pinProblems(ci: Workflow): string[] {
  const step = ci.jobs.plugin!.steps!.find((one) => one.name === TAG_STEP);
  const refused = (step?.run ?? '').includes(ASKED) && /^\n *echo "::error::[^\n]*"\n *exit 1\n *fi\n/.test(step!.run!.split(ASKED)[1]!);
  const problems = refused ? [] : ['ci.yml: plugin does not refuse a marketplace whose tag is not on GitHub'];
  // The gate needs a green CI on the version commit before its tag, so the push of its branch alone does not ask.
  return step?.if === "${{ !startsWith(github.ref, 'refs/heads/release/') }}" ? problems : [...problems, 'ci.yml: plugin does not ask on every run but the push of a version commit'];
}

test('test 1591: a release refuses a marketplace that names another tag than its own, and CI refuses one whose tag is not on GitHub', () => {
  const noTag = 'ci.yml: plugin does not refuse a marketplace whose tag is not on GitHub';
  const changed = (edit: (step: { run?: string; if?: string }) => void): string[] => {
    const ci = read('ci.yml');
    edit(ci.jobs.plugin!.steps!.find((one) => one.name === TAG_STEP)!);
    return pinProblems(ci);
  };
  assert.deepEqual(changed(() => {}), []);
  assert.deepEqual(changed((step) => { step.run = ''; }), [noTag]);
  assert.deepEqual(changed((step) => { step.run = step.run!.replace('refs/tags/', 'refs/heads/'); }), [noTag]);
  assert.deepEqual(changed((step) => { step.run = step.run!.replace('exit 1', 'true'); }), [noTag]);
  assert.deepEqual(changed((step) => { step.if = "github.event_name == 'push'"; }), ['ci.yml: plugin does not ask on every run but the push of a version commit']);
  assert.ok(paperProblems(ROOT, '9.9.9').some((problem) => /^\.claude-plugin\/marketplace\.json names the plugin of v[\w.-]+, not of v9\.9\.9$/.test(problem)));
});
