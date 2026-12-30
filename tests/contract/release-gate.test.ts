import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from 'yaml';
import { GIT_IMAGES } from '../environments/matrix.ts';
import { chosenTests } from '../harness/chosen.ts';
import { ROOT } from '../harness/sets.ts';
import { SEED } from '../numbers.ts';
import { testFolder } from '../harness/tool.ts';
import { disttag, gateRun, JUDGE, packageProblem, tagProblem, WHOLE } from '../release/allowed.ts';
import { leave, linuxRun, MARK, marked, rowsOf, verdict, type Found } from '../release/gate.ts';
import { jobsOf, type Api, type Job, type Run } from '../release/github.ts';
import { notesOf, paperProblems, POINTS } from '../release/papers.ts';
import { chosenParts, FAULT_MACHINES, inputProblems, narrowed, parts, type Chosen } from '../release/parts.ts';
import { partOf, readEntries } from '../sabotage/run.ts';

type Step = { id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type WorkflowJob = { name?: string; if?: string; needs?: string | string[]; permissions?: Record<string, string>; strategy?: { 'fail-fast'?: boolean; matrix?: { include?: string } }; steps?: Step[]; uses?: string };
type Workflow = { 'run-name'?: string; on: Record<string, any>; env?: Record<string, string>; jobs: Record<string, WorkflowJob> };

const read = (name: string): Workflow => parse(readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8')) as Workflow;
const all = parts();
const NARROWED = "inputs.jobs || inputs.tests || (inputs.os && inputs.os != 'all') || inputs.changed || inputs.faults";

test('test 1428: the input check refuses a job or a test that would be left out without a red, and takes the inputs that match', () => {
  const chosen = (jobs: string, tests: string, os: string): Chosen => ({ jobs, tests, os });
  for (const good of [chosen('', '', 'all'), chosen('limits', 'test 251', 'all'), chosen('limits,deadlines', 'test 251, test 163', ''), chosen('commit', '', 'windows-latest'), chosen('commit', 'test 26', 'windows-latest'), chosen('', '', 'macos-latest')]) assert.deepEqual(inputProblems(good), [], JSON.stringify(good));
  const only = (jobs: string, tests: string, os: string, expected: RegExp[]) => {
    const problems = inputProblems(chosen(jobs, tests, os));
    assert.equal(problems.length, expected.length, problems.join('; '));
    expected.forEach((pattern, i) => assert.match(problems[i]!, pattern));
  };
  only('limit', '', 'all', [/there is no job 'limit'/]);
  only('limits, environments', '', 'all', [/there is no job ' environments'/]);
  only('', 'test 251', 'all', [/name the jobs that hold the tests too/]);
  only('limits,deadlines', 'test 251', 'all', [/the job deadlines holds none of test 251/]);
  only('limits', 'test 251,test 163', 'all', [/no chosen job holds a test named test 163/]);
  only('limits', 'test 251,251', 'all', [/'251' is not a test id/]);
  only('limits', ' , ', 'all', [/names no test id/]);
  only('limits', '', 'windows-latest', [/the job limits has no part on windows-latest/]);
  only('install', 'test 251', 'all', [/no chosen job holds a test named test 251/, /the job install holds none of test 251/]);
  assert.deepEqual(chosenTests(' tests 248 ,test 251,'), ['test 248', 'test 251']);
  const cli = (env: Record<string, string>) => spawnSync(process.execPath, [join(ROOT, 'tests', 'release', 'parts.ts')], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, LAWCHECK_JOBS: '', LAWCHECK_ONLY: '', LAWCHECK_OS: '', ...env } });
  const good = cli({ LAWCHECK_JOBS: 'seeds' });
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /^parts=\[.*\]\n$/);
  const seeds = (JSON.parse(good.stdout.slice('parts='.length)) as { run: string }[]).map((part) => /^LAWCHECK_SEED=(\d+) /.exec(part.run)?.[1]);
  assert.equal(seeds.length, 2);
  assert.ok(seeds[0] !== undefined && seeds[0] === seeds[1], seeds.join());
  const bad = cli({ LAWCHECK_JOBS: 'limit' });
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /^::error::jobs: there is no job 'limit'/);
});

test('test 1432: only a run with no inputs takes the title and the job name that a release asks for', () => {
  const gate = read('release-gate.yml');
  assert.deepEqual([WHOLE, JUDGE], ['Release gate', 'release gate']);
  assert.equal(gate['run-name'], `\${{ (${NARROWED}) && format('Chosen parts of the release gate (jobs={0} tests={1} os={2}{3}{4})', inputs.jobs || 'all', inputs.tests || 'all', inputs.os || 'all', inputs.changed && format(' changed={0}', inputs.changed) || '', inputs.faults && format(' faults={0}', inputs.faults) || '') || '${WHOLE}' }}`);
  assert.equal(gate.jobs.judge!.name, `\${{ (${NARROWED}) && 'chosen parts' || '${JUDGE}' }}`);
  assert.deepEqual(Object.keys(gate.on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(gate.on.workflow_dispatch.inputs), ['jobs', 'tests', 'os', 'changed', 'faults']);
});

// What would let a red of the gate pass, or a part stay out of it, unseen.
function gateProblems(gate: Workflow): string[] {
  const { package: pack, part, judge } = gate.jobs;
  const step = (job: WorkflowJob | undefined, holds: string): Step | undefined => (job?.steps ?? []).find((one) => [one.run, one.with?.name, one.with?.pattern].includes(holds));
  const kept = step(judge, 'release-gate');
  const facts: [string, boolean][] = [
    ['the jobs are not package, part and judge', Object.keys(gate.jobs).join() === 'package,part,judge'],
    ['a job or a step of the parts has a condition that can leave a part out', pack?.if === undefined && part?.if === undefined && (part?.steps ?? []).filter((one) => one.if !== undefined).map((one) => one.if).join() === '${{ !matrix.offline }},${{ matrix.offline }},${{ always() && matrix.shard }}'],
    ['the parts are not those of tests/release/parts.ts', part?.strategy?.matrix?.include === '${{ fromJSON(needs.package.outputs.parts) }}' && (pack?.steps ?? []).some((one) => one.id === 'parts' && one.run === 'node tests/release/parts.ts | tee -a "$GITHUB_OUTPUT"')],
    ['a red part stops the others', part?.strategy?.['fail-fast'] === false],
    ['a part does not run its command', step(part, '${{ matrix.run }}') !== undefined && (part?.steps ?? []).some((one) => one.env?.RUN === '${{ matrix.run }}' && one.run?.trimEnd().endsWith('LAWCHECK_ONLY="$LAWCHECK_ONLY" LAWCHECK_TOOL_STARTED="$LAWCHECK_TOOL_STARTED" bash -ec "$RUN"') === true)],
    ['the verdict does not wait for every part, or is skipped when one is red', judge?.if === 'always()' && [judge.needs].flat().join() === 'package,part' && step(judge, 'node tests/release/gate.ts')?.if === undefined],
    ['the verdict of a run that counts for no release is kept', kept?.if === "${{ steps.judge.outputs.counts == 'true' }}" && step(judge, 'node tests/release/gate.ts')?.id === 'judge'],
    ['the package is kept for less than 30 days', step(pack, 'package')?.with?.['retention-days'] === 30 && kept?.with?.['retention-days'] === 30],
    ['an input is written into a script', !Object.values(gate.jobs).flatMap((job) => job.steps ?? []).some((one) => /\$\{\{[^}]*inputs\./.test(one.run ?? ''))],
    ['an input does not reach the steps', gate.env?.LAWCHECK_JOBS === '${{ inputs.jobs }}' && gate.env.LAWCHECK_ONLY === '${{ inputs.tests }}' && gate.env.LAWCHECK_OS === '${{ inputs.os }}'],
  ];
  return facts.filter(([, holds]) => !holds).map(([problem]) => problem);
}

test('test 1641: release-gate.yml runs every part of tests/release/parts.ts, and a job left out, skipped or let through is refused', () => {
  assert.deepEqual(gateProblems(read('release-gate.yml')), []);
  const changed = (edit: (jobs: Record<string, WorkflowJob>) => void): string[] => {
    const gate = read('release-gate.yml');
    edit(gate.jobs);
    return gateProblems(gate);
  };
  assert.deepEqual(changed((jobs) => { jobs.extra = {}; }), ['the jobs are not package, part and judge']);
  assert.deepEqual(changed((jobs) => { jobs.part!.if = "matrix.os != 'macos-latest'"; }), ['a job or a step of the parts has a condition that can leave a part out']);
  assert.deepEqual(changed((jobs) => { jobs.part!.steps!.find((one) => one.run === '${{ matrix.run }}')!.if = "matrix.job != 'limits'"; }), ['a job or a step of the parts has a condition that can leave a part out']);
  assert.deepEqual(changed((jobs) => { jobs.part!.strategy!.matrix!.include = '[]'; }), ['the parts are not those of tests/release/parts.ts']);
  assert.deepEqual(changed((jobs) => { jobs.judge!.if = '${{ !cancelled() }}'; }), ['the verdict does not wait for every part, or is skipped when one is red']);
  assert.deepEqual(changed((jobs) => { jobs.judge!.needs = ['package']; }), ['the verdict does not wait for every part, or is skipped when one is red']);
  assert.deepEqual(changed((jobs) => { jobs.judge!.steps!.find((one) => one.with?.name === 'release-gate')!.if = 'always()'; }), ['the verdict of a run that counts for no release is kept']);
  const named = /Jobs to run, comma separated with no spaces: ([a-z, ]+)\./.exec(read('release-gate.yml').on.workflow_dispatch.inputs.jobs.description)![1]!.split(', ');
  assert.deepEqual(named.sort(), [...new Set(all.map((part) => part.job))].sort());
});

test('test 1642: the parts share the long tests with none left out: each git once, each limit once, and the package on three systems', () => {
  assert.equal(new Set(all.map((part) => part.name)).size, all.length);
  assert.deepEqual(all.flatMap((part) => /LAWCHECK_GIT_IMAGE=(\S+)/.exec(part.run)?.[1] ?? []).sort(), [...GIT_IMAGES].sort());
  const limits = all.filter((part) => part.job === 'limits').map((part) => part.run);
  const ids = (run: string, skipped: boolean): string[] => [...run.matchAll(/(--skip )?'(test \d+)'/g)].filter((found) => (found[1] !== undefined) === skipped).map((found) => found[2]!);
  const alone = limits.flatMap((run) => ids(run, false)).sort();
  const rest = limits.filter((run) => ids(run, true).length > 0);
  assert.equal(rest.length, 1, 'one part runs every limit that has no part of its own');
  assert.deepEqual(ids(rest[0]!, true).sort(), alone);
  assert.equal(new Set(alone).size, alone.length);
  for (const run of limits) assert.match(run, /docker run --rm --network none .* -e LAWCHECK_ONLY /);
  for (const job of ['install', 'deadlines']) assert.deepEqual(all.filter((part) => part.job === job).map((part) => part.os).sort(), ['macos-latest', 'ubuntu-latest', 'windows-latest'], job);
  assert.deepEqual(all.filter((part) => part.job === 'beside').map((part) => /--part (\w+)$/.exec(part.run)?.[1]).sort(), ['heavy', 'light', 'pair']);
  assert.deepEqual(all.filter((part) => part.offline).map((part) => part.job).sort(), [...Array<string>(7).fill('sabotage'), 'seeds', 'seeds']);
});

const START = '2026-12-22T10:00:00Z';
const ended = (name: string, conclusion: string | null, more: Partial<Job> = {}): Job => ({ name, status: conclusion === null ? 'in_progress' : 'completed', conclusion, started_at: START, completed_at: '2026-12-22T10:05:07Z', runner_name: 'GitHub Actions 1', run_attempt: 1, ...more });
const names = ['package', ...all.map((part) => part.name)];
const ci: Run = { id: 7, event: 'push', status: 'completed', conclusion: 'success', display_title: 'a commit', html_url: 'https://example.invalid/7' };

const answers = (jobs: Job[]): Api => () => [{ jobs }];
function judged(jobs: Job[], more: Partial<Found> = {}, papers: string[] = [], rehearsal = false) {
  return verdict(rowsOf(all, { jobs: jobsOf(answers(jobs), '1'), mark: false, linux: ci, merged: { Windows: true, macOS: true }, ...more }, true), true, papers, rehearsal);
}
const green = names.map((name) => ended(name, 'success'));
const but = (name: string, ...jobs: Job[]): Job[] => [...green.filter((job) => job.name !== name), ...jobs];

test('test 1643: the gate is green only when every part is: one that is red, cancelled, skipped, timed out, unfinished or missing turns it red and is named', () => {
  const whole = judged(green);
  assert.deepEqual([whole.green, whole.counts], [true, true]);
  assert.match(whole.text, /^## PASS\n\nThis commit may be released\.\n/);
  assert.match(whole.text, /^\| package \| green \| 5:07 \| {2}\|$/m);
  for (const name of names) for (const [result, jobs] of [
    ['red', [ended(name, 'failure')]],
    ['cancelled', [ended(name, 'cancelled')]],
    ['skipped', [ended(name, 'skipped')]],
    ['timed_out', [ended(name, 'timed_out')]],
    ['in_progress', [ended(name, null)]],
    ['missing', []],
  ] as const) {
    const one = judged(but(name, ...jobs));
    assert.deepEqual([one.green, one.counts], [false, false], `${name} ${result}`);
    assert.ok(one.text.startsWith(`## FAIL: ${name}\n\nThis commit may not be released.\n`), one.text);
    assert.ok(one.text.includes(`| ${name} | ${result} |`), `${name} ${result}`);
  }
  const merged = judged(green, { merged: { Windows: false, macOS: true } });
  assert.ok(merged.text.startsWith('## FAIL: the shards of Windows as one run\n'), merged.text);
  assert.match(judged(but('papers', ended('papers', 'success', { completed_at: '2026-12-22T10:12:30Z' }))).text, /^\| papers \| green \| 12:30 \| longer than 12 minutes: split it \|$/m);
});

test('test 1644: only the last attempt of a run counts: a part that ran again by its new result, and a part the last attempt never made as missing', () => {
  const again = (jobs: Job[]): Job[] => jobs.map((job) => ({ ...job, run_attempt: 2 }));
  const twice = (first: string, second: string) => judged([...again(but('papers', ended('papers', second))), ...but('papers', ended('papers', first))]);
  assert.equal(twice('failure', 'success').green, true);
  assert.equal(twice('success', 'failure').green, false);
  assert.equal(twice('success', 'cancelled').green, false);
  // "Re-run all jobs", then cancelled once the package was built: GitHub made no part, and those of the first attempt were tested with another package.
  const cut = judged([...green, ...again([ended('package', 'success')])]);
  assert.deepEqual([cut.green, cut.counts], [false, false]);
  for (const part of all) assert.ok(cut.text.includes(`| ${part.name} | missing |`), part.name);
});

test('test 1645: the mark of the macOS set stands in only for a macOS part that GitHub gave no machine', () => {
  const mac = all.find((part) => part.os === 'macos-latest')!.name;
  const windows = all.find((part) => part.os === 'windows-latest')!.name;
  const none = { runner_name: null, started_at: null, completed_at: null };
  const held = judged(but(mac, ended(mac, 'cancelled', none)), { mark: true });
  assert.equal(held.counts, true, held.text);
  assert.match(held.text, new RegExp(`\\| ${mac} \\| green \\|  \\| GitHub had no machine; the mark "${MARK}" stands in \\|`));
  assert.equal(judged(but(mac, ended(mac, 'cancelled', none))).green, false, 'without the mark');
  for (const conclusion of ['failure', 'cancelled']) assert.equal(judged(but(mac, ended(mac, conclusion)), { mark: true }).green, false, `a part that ran and is ${conclusion}`);
  assert.equal(judged(but(windows, ended(windows, 'cancelled', none)), { mark: true }).green, false, 'Windows has no such mark');
  assert.equal(judged(but(mac), { mark: true }).green, false, 'a part this run never made');
  const status = (context: string, state: string): Api => () => [{ statuses: [{ context, state }] }];
  assert.deepEqual([marked(status(MARK, 'success'), 'c'), marked(status(MARK, 'failure'), 'c'), marked(status('another', 'success'), 'c')], [true, false, false]);
});

test('test 1646: Linux is read from the newest run of CI on the commit that a push or a person started, and none, a red one and one of a pull request leave the gate red', () => {
  const runs = (...found: Partial<Run>[]): Api => (path) => (path === 'actions/workflows/ci.yml/runs?head_sha=c&per_page=100' ? [{ workflow_runs: found.map((run) => ({ ...ci, ...run })) }] : []);
  assert.equal(linuxRun(runs({ id: 1, conclusion: 'failure' }, { id: 2 }), 'c')?.id, 2);
  assert.equal(linuxRun(runs({ event: 'workflow_dispatch' }), 'c')?.id, 7);
  assert.equal(linuxRun(runs({ event: 'pull_request' }), 'c'), undefined);
  for (const linux of [undefined, { ...ci, conclusion: 'failure' }, { ...ci, conclusion: 'cancelled' }, { ...ci, status: 'in_progress', conclusion: null }]) {
    const one = judged(green, { linux });
    assert.ok(!one.counts && one.text.startsWith('## FAIL: Linux, the whole set on every Node\n'), one.text);
  }
});

test('test 1647: a rehearsal and a run of chosen parts are judged and count for no release', () => {
  const rehearsal = judged(green, {}, ['CHANGELOG.md has no section for 1.0.0'], true);
  assert.deepEqual([rehearsal.green, rehearsal.counts], [true, false]);
  assert.match(rehearsal.text, /this run is a rehearsal and counts for no release\.\n[^]*What a release still needs:\n\n- CHANGELOG\.md has no section for 1\.0\.0\n/);
  assert.equal(judged(but('papers', ended('papers', 'failure')), {}, [], true).green, false);
  const chosen = chosenParts({ jobs: 'deadlines', tests: '', os: 'all' });
  assert.equal(chosen.length, 3);
  const jobs = jobsOf(answers(green.filter((job) => job.name === 'package' || chosen.some((part) => part.name === job.name))), '1');
  const partial = verdict(rowsOf(chosen, { jobs, mark: false, linux: undefined, merged: {} }, false), false, [], false);
  assert.deepEqual([partial.green, partial.counts], [true, false]);
  assert.match(partial.text, /A run of chosen parts counts for no release\./);
});

const MANIFESTS = ['package-lock.json', 'plugin/.claude-plugin/plugin.json', 'plugin/.codex-plugin/plugin.json', 'plugin/.plugin/plugin.json', 'plugin/.antigravity-plugin/plugin.json'];

test('test 1648: a release lacks each paper that is missing or of another version, and the results of the four points the lead runs', () => {
  const folder = testFolder('lawcheck-papers-');
  try {
    const write = (path: string, value: unknown): void => {
      mkdirSync(dirname(join(folder.dir, path)), { recursive: true });
      writeFileSync(join(folder.dir, path), typeof value === 'string' ? value : JSON.stringify(value));
    };
    const results = Object.fromEntries(Object.keys(POINTS).map((point) => [point, { version: '1.2.0', result: 'green' }]));
    const complete = (): void => {
      for (const path of MANIFESTS) write(path, { version: '1.2.0' });
      write('.claude-plugin/marketplace.json', { plugins: [{ name: 'lawcheck', source: { ref: 'v1.2.0' } }] });
      write('CHANGELOG.md', '# Changelog\n\n## [1.2.0] - 2026-12-30\n\nIt checks.\n\n## [1.1.0]\n\nOld.\n');
      write('tests/release/results.json', results);
    };
    const lacks = (path: string, value: unknown): string[] => {
      complete();
      write(path, value);
      return paperProblems(folder.dir, '1.2.0');
    };
    assert.deepEqual(lacks('tests/release/results.json', results), []);
    for (const path of MANIFESTS) assert.deepEqual(lacks(path, { version: '1.1.0' }), [`${path} says 1.1.0, not 1.2.0`]);
    assert.deepEqual(lacks('.claude-plugin/marketplace.json', { plugins: [{ name: 'lawcheck', source: { ref: 'v1.1.0' } }] }), ['.claude-plugin/marketplace.json names the plugin of v1.1.0, not of v1.2.0']);
    for (const text of ['## [1.2.0]\n\n## [1.1.0]\n\nOld.\n', '## [1.1.0]\n\nOld.\n']) assert.deepEqual(lacks('CHANGELOG.md', text), ['CHANGELOG.md has no section for 1.2.0']);
    assert.deepEqual(lacks('CHANGELOG.md', '## [Unreleased]\n\nLater.\n\n## [1.2.0]\n\nIt checks.\n'), ['CHANGELOG.md still has text under Unreleased']);
    assert.deepEqual(lacks('CHANGELOG.md', '## [Unreleased]\n\n## [1.2.0]\n\nIt checks.\n'), []);
    assert.equal(lacks('tests/release/results.json', {}).length, 4);
    for (const [point, what] of Object.entries(POINTS)) {
      assert.deepEqual(lacks('tests/release/results.json', { ...results, [point]: undefined }), [`${what}: tests/release/results.json has no ${point}`]);
      assert.deepEqual(lacks('tests/release/results.json', { ...results, [point]: { version: '1.1.0', result: 'green' } }), [`${what}: the result in tests/release/results.json is of 1.1.0, not of 1.2.0`]);
      assert.deepEqual(lacks('tests/release/results.json', { ...results, [point]: { version: '1.2.0', result: 'red' } }), [`${what}: the result in tests/release/results.json is red, not green`]);
    }
    assert.equal(notesOf('## [1.2.0]\n\nIt checks.\n\n## [1.1.0]\n', '1.2.0'), 'It checks.');
    const one = judged(green, {}, ['a paper'], false);
    assert.ok(!one.counts && one.text.startsWith('## FAIL: papers\n'), one.text);
  } finally {
    folder.remove();
  }
});

type Made = { run?: Partial<Run>; judge?: string | null; kept?: string[]; expired?: boolean };

// GitHub as release.yml meets it: the runs of the gate by commit, the job that judged each, and what each kept.
function gitHub(commit: string, made: Made[]): Api {
  return (path) => {
    if (path === `actions/workflows/release-gate.yml/runs?head_sha=${commit}&per_page=100`) return [{ workflow_runs: made.map(({ run }, i) => ({ ...ci, id: i + 1, event: 'workflow_dispatch', display_title: WHOLE, ...run })) }];
    const [, id, what] = /^actions\/runs\/(\d+)\/(jobs|artifacts)\?/.exec(path) ?? [];
    const { judge = 'success', kept = ['package', 'release-gate'], expired = false } = made[Number(id) - 1] ?? {};
    if (what === 'jobs') return [{ jobs: judge === null ? [] : [ended(JUDGE, judge)] }];
    return what === 'artifacts' ? [{ artifacts: kept.map((name) => ({ name, expired })) }] : [{ workflow_runs: [] }];
  };
}

test('test 1649: a release takes the package of a green whole gate on its commit, and refuses a red one, one of chosen parts, a rehearsal, an unfinished one, one on another commit and none', () => {
  assert.deepEqual(gateRun(gitHub('c', [{}]), 'c'), { run: 1, refused: [] });
  for (const [made, why] of [
    [{ judge: 'failure' }, /its job release gate is failure/],
    [{ judge: 'cancelled' }, /its job release gate is cancelled/],
    [{ judge: null }, /its job release gate is missing/],
    [{ run: { display_title: 'Chosen parts of the release gate (jobs=limits tests=all os=all)' } }, /not a whole run of the gate/],
    [{ run: { event: 'push' } }, /not a whole run of the gate/],
    [{ run: { status: 'in_progress', conclusion: null } }, /it is still going, and the release waits for it/],
    [{ kept: ['package'] }, /it kept no release-gate: it was a rehearsal/],
    [{ expired: true }, /it kept no release-gate and no package/],
  ] as [Made, RegExp][]) {
    const { run, refused } = gateRun(gitHub('c', [made]), 'c');
    assert.equal(run, null, String(why));
    assert.match(refused.join(), why);
  }
  assert.deepEqual(gateRun(gitHub('another', [{}]), 'c'), { run: null, refused: [] });
  assert.equal(gateRun(gitHub('c', [{ run: { conclusion: 'cancelled' } }]), 'c').run, 1, 'macOS parts with no machine leave the run cancelled, and its verdict green');
});

test('test 1652: the newest whole gate on a commit decides alone: an older green one does not stand in for a red, cancelled or unfinished one, and a run of chosen parts changes nothing', () => {
  const chosen: Made = { run: { display_title: 'Chosen parts of the release gate (jobs=limits tests=all os=all)' }, judge: 'failure' };
  for (const [newest, why] of [
    [{ judge: 'failure', run: { conclusion: 'failure' } }, /its job release gate is failure, and the run ended as failure$/],
    [{ judge: 'cancelled', run: { conclusion: 'cancelled' } }, /its job release gate is cancelled, and the run ended as cancelled$/],
    [{ judge: null, run: { conclusion: 'cancelled' } }, /its job release gate is missing, and the run ended as cancelled$/],
    [{ judge: null, run: { status: 'in_progress', conclusion: null } }, /it is still going, and the release waits for it$/],
    [{ judge: null, run: { status: 'queued', conclusion: null } }, /it is still going, and the release waits for it$/],
  ] as [Made, RegExp][]) {
    const url = 'https://example.invalid/2';
    const { run, refused } = gateRun(gitHub('c', [{}, { ...newest, run: { ...newest.run, html_url: url } }, chosen]), 'c');
    assert.equal(run, null, String(why));
    assert.equal(refused.length, 2, refused.join('; '));
    assert.match(refused[1]!, why);
    assert.ok(refused[1]!.startsWith(`${url}: `), refused[1]);
  }
  assert.equal(gateRun(gitHub('c', [{ judge: 'failure' }, {}]), 'c').run, 2, 'a newer green one after a red one');
  assert.equal(gateRun(gitHub('c', [{}, chosen]), 'c').run, 1, 'chosen parts that ran later');
  const twoAttempts: Api = (path) => (path.includes('/jobs?') ? [{ jobs: [ended(JUDGE, 'success'), ended('package', 'success', { run_attempt: 2 })] }] : gitHub('c', [{ run: { conclusion: 'cancelled' } }])(path));
  assert.match(gateRun(twoAttempts, 'c').refused.join(), /its job release gate is missing/, 'the verdict of an earlier attempt');
});

test('test 1650: a release refuses a tag of another version, a tag moved since it was pushed, and a package other than the one the gate judged', () => {
  const at = (sha: string): Api => (path) => (path === 'commits/refs/tags/v1.2.0' ? [{ sha }] : []);
  assert.equal(tagProblem(at('c'), 'v1.2.0', 'c', '1.2.0'), null);
  assert.match(tagProblem(at('c'), 'v1.2.1', 'c', '1.2.0')!, /the tag v1\.2\.1 is not v1\.2\.0/);
  assert.match(tagProblem(at('d'), 'v1.2.0', 'c', '1.2.0')!, /now names d, and this run is for c/);
  assert.deepEqual(['1.2.0', '1.2.0-alpha.3', '1.2.0-rc.1', '1.2.0-1'].map(disttag), ['latest', 'alpha', 'rc', 'next']);
  const folder = testFolder('lawcheck-package-');
  try {
    const file = join(folder.dir, 'package', 'lawcheck-1.2.0.tgz');
    const gate = (version: string, commit: string, sha256: string): void => leave(join(folder.dir, 'release-gate'), { version, commit, sha256 }, '## [1.2.0]\n\nIt checks.\n');
    mkdirSync(join(folder.dir, 'package'));
    writeFileSync(file, 'the package');
    const sha = createHash('sha256').update('the package').digest('hex');
    gate('1.2.0', 'c', sha);
    assert.equal(packageProblem(folder.dir, 'c', '1.2.0'), null);
    assert.equal(readFileSync(join(folder.dir, 'release-gate', 'notes.md'), 'utf8'), 'It checks.\n\n## Install\n\n```\nnpm install --global lawcheck@1.2.0\n```\n');
    assert.match(packageProblem(folder.dir, 'd', '1.2.0')!, /the gate judged 1\.2\.0 at c, not 1\.2\.0 at d/);
    cpSync(join(ROOT, 'package.json'), file);
    assert.match(packageProblem(folder.dir, 'c', '1.2.0')!, new RegExp(`and the gate judged ${sha}$`));
    gate('1.1.0', 'c', sha);
    assert.match(packageProblem(folder.dir, 'c', '1.2.0')!, /the gate judged 1\.1\.0 at c/);
  } finally {
    folder.remove();
  }
});

test('test 1651: release.yml publishes only the package its check passed, builds and tests nothing, and gives the publishing token to no job that holds code of the repository', () => {
  const release = read('release.yml');
  assert.deepEqual(release.on, { push: { tags: ['v*'] } });
  const steps = Object.values(release.jobs).flatMap((job) => job.steps ?? []);
  for (const step of steps) assert.doesNotMatch(step.run ?? '', /npm (ci|test|pack|run)\b|tests\/run\.ts/);
  const { check, publish } = release.jobs;
  const ran = check!.steps!.map((step) => step.run ?? '').filter((run) => run !== '');
  assert.equal(ran[0], 'node tests/release/allowed.ts');
  assert.match(ran[1]!, /^node tests\/release\/allowed\.ts package\n/);
  assert.equal(ran.length, 2);
  assert.equal(check!.if, undefined);
  assert.deepEqual([check!.steps!.find((step) => step.id === 'gate')!.if, check!.permissions], [undefined, { contents: 'read', actions: 'read' }]);
  const taken = check!.steps!.find((step) => step.uses?.startsWith('actions/download-artifact@'))!;
  assert.deepEqual([taken.with!['run-id'], taken.with!.pattern], ['${{ steps.gate.outputs.run }}', '{package,release-gate}']);
  assert.deepEqual([publish!.needs, publish!.if], ['check', "needs.check.outputs.published == 'false'"]);
  for (const [name, job] of Object.entries(release.jobs)) {
    if (name !== 'check') assert.ok([job.needs].flat().includes('check'), `${name} waits for the check`);
    if (job.permissions?.['id-token'] === 'write') assert.ok(!job.steps!.some((step) => step.uses?.startsWith('actions/checkout@')), name);
  }
});

const faultRuns = (chosen: Partial<Chosen> = {}): string[] => chosenParts({ jobs: 'sabotage', tests: '', os: 'all', ...chosen }).map((part) => part.run);
const shares = (runs: string[]): string[] => runs.map((run) => /(?:--part |LAWCHECK_FAULT_PART=)(\d+\/\d+)/.exec(run)![1]!);
const numbered = (count: number): string[] => Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);

test('test 2410: every planted fault, one added to the list too, runs on exactly one of the machines of the release gate, at most 8', () => {
  const listed = readEntries(readFileSync(join(ROOT, 'tests', 'sabotage', 'list.json'), 'utf8'));
  const added = { ...listed[0]!, id: 'added-tomorrow', killedBy: 'test 999999: no time of it is measured' };
  for (const list of [listed, [...listed, added], listed.slice(0, 2)]) {
    const taken = shares(faultRuns()).flatMap((share) => partOf(list, ...(share.split('/').map(Number) as [number, number])));
    assert.deepEqual(taken.map((entry) => entry.id).sort(), list.map((entry) => entry.id).sort());
  }
  assert.ok(FAULT_MACHINES <= 8);
  assert.deepEqual(shares(faultRuns()), numbered(FAULT_MACHINES));
  assert.ok(faultRuns()[0]!.endsWith('node tests/run.ts nightly --group sabotage'));
  for (const run of faultRuns().slice(1)) assert.match(run, /^LAWCHECK_SPEED=nightly LAWCHECK_SEED=\d+ node tests\/sabotage\/run\.ts --part \d+\/\d+$/);
});

test('test 2411: the release gate runs the faults of a change, or the faults named, on runs of chosen parts alone, and refuses anything else in those inputs', () => {
  const [one, other] = readEntries(readFileSync(join(ROOT, 'tests', 'sabotage', 'list.json'), 'utf8')).map((entry) => entry.id);
  const changed = 'abcdef0123456789abcdef0123456789abcdef01';
  const asNightly = `LAWCHECK_SPEED=nightly LAWCHECK_SEED=${SEED}`;
  assert.deepEqual(faultRuns({ changed }), numbered(FAULT_MACHINES).map((share) => `${asNightly} node tests/sabotage/run.ts --part ${share} --changed ${changed}`));
  assert.deepEqual(faultRuns({ faults: `${one},${other}` }), numbered(2).map((share) => `${asNightly} node tests/sabotage/run.ts --part ${share} ${one} ${other}`));
  const problems = (chosen: Partial<Chosen>): string[] => inputProblems({ jobs: 'sabotage', tests: '', os: 'all', ...chosen });
  assert.deepEqual([problems({ changed }), problems({ faults: one! })], [[], []]);
  assert.equal(narrowed({ jobs: '', tests: '', os: 'all', changed }), true);
  assert.deepEqual(problems({ changed: 'main; id' }), ["changed: 'main; id' is not a commit hash"]);
  assert.deepEqual(problems({ faults: '$(id)' }), ["faults: no entry of tests/sabotage/list.json has the id '$(id)'"]);
  assert.deepEqual(problems({ jobs: '', changed }), ['changed and faults narrow the planted faults alone: name jobs=sabotage and no tests']);
});

test('test 2412: a newer run of chosen parts on a branch stops the older one, and a whole run of the release gate is stopped by none', () => {
  const { concurrency } = read('release-gate.yml') as unknown as { concurrency: { group: string; 'cancel-in-progress': boolean } };
  assert.equal(concurrency['cancel-in-progress'], true);
  assert.equal(concurrency.group, `\${{ (${NARROWED}) && format('chosen parts of the release gate on {0}', github.ref) || format('whole release gate {0}', github.run_id) }}`);
});
