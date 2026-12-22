import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { STARTED_VARIABLE } from '../harness/inside.ts';
import { type Event } from '../harness/merge.ts';
import { continueOnErrorProblems } from '../harness/workflows.ts';
import { groupDirs, perPushFiles, PLATFORM_TESTS, ROOT, setFiles } from '../harness/sets.ts';
import { balance, matrix, measureShards, plannedWalls, planProblems, readPlan, runsFor, SYSTEMS, wallOf, type Plan, type Run } from '../harness/shards.ts';
import { ok, recorded } from './shards-bench.ts';

test('question 95: every test file of each system\'s per-push set is in exactly one shard of tests/harness/shards.json', () => {
  assert.deepEqual(planProblems(readPlan()), []);
});

test('question 95: a plan that leaves a file out, names one twice, or names a file that is no test is refused (control)', () => {
  const plan = readPlan();
  const shards = plan.shards.linux!;
  const at = shards.findIndex((list) => list.length > 1);
  const other = at === 0 ? 1 : 0;
  const file = shards[at]![0]!;
  const changed = (index: number, list: string[]): Plan => ({ ...plan, shards: { ...plan.shards, linux: shards.map((s, i) => (i === index ? list : s)) } });
  assert.deepEqual(planProblems(changed(at, shards[at]!.slice(1))).filter((p) => p.startsWith('linux:')), [`linux: ${file} is in no shard`]);
  assert.deepEqual(planProblems(changed(other, [...shards[other]!, file])).filter((p) => p.startsWith('linux:')), [`linux: ${file} is in shards ${[at + 1, other + 1].sort().join(' and ')}`]);
  assert.deepEqual(planProblems(changed(at, [...shards[at]!, 'tests/unit/none.test.ts'])).filter((p) => p.startsWith('linux:')), [`linux: shard ${at + 1} names tests/unit/none.test.ts, which is not a test file of the per-push set of linux`]);
});

type Step = { id?: string; shell?: string; 'working-directory'?: string; name?: string; uses?: string; if?: string; env?: Record<string, string>; run?: string; with?: Record<string, unknown>; 'continue-on-error'?: unknown };

type CiJob = { 'continue-on-error'?: unknown; permissions?: Record<string, string>; needs?: string | string[]; if?: string; 'runs-on'?: string; outputs?: Record<string, string>; strategy?: { matrix?: { include?: unknown } }; steps?: Step[] };

type Ci = { on?: Record<string, { inputs?: Record<string, unknown> } | null>; concurrency?: unknown; jobs: Record<string, CiJob> };

type Release = { on: Record<string, unknown>; jobs: Record<string, CiJob & { uses?: string; with?: Record<string, unknown> }> };

// One group per pull request, whose older run a new push cancels; every other run is a group of its own, so nothing cancels or holds back a run on main or a release's verify.
const CONCURRENCY = { group: "ci-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}", 'cancel-in-progress': "${{ github.event_name == 'pull_request' }}" };

const OS: Record<(typeof SYSTEMS)[number], RegExp> = { linux: /^ubuntu-/, win32: /^windows-/, darwin: /^macos-/ };

const START_STEP = ['started=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" --jq .run_started_at) || started=', 'echo "at=$started" >> "$GITHUB_OUTPUT"'];

const START_STEP_KEYS = ['env', 'id', 'name', 'run'];

const isStartStep = (s: Step): boolean => s.id !== undefined && JSON.stringify(Object.keys(s).sort()) === JSON.stringify(START_STEP_KEYS) && s.name === 'The start of the run' && JSON.stringify(s.env) === JSON.stringify({ GH_TOKEN: '${{ github.token }}' }) && JSON.stringify(commandLines(s.run)) === JSON.stringify(START_STEP);

const commandLines = (run: string | undefined): string[] => (run ?? '').split('\n').filter((line) => line.trim() !== '');

// Linux runs on every run; Windows and macOS only when the run asks for them, which a pull request and a push to main do not.
const asked = (system: string): string => `inputs.systems == 'all' || inputs.systems == '${system}'`;

const SHARD_IF: Record<string, string | undefined> = { win32: asked('windows'), darwin: asked('macos') };

const MERGE_IF: Record<string, string> = { linux: '${{ !cancelled() }}', win32: `\${{ !cancelled() && (${asked('windows')}) }}`, darwin: `\${{ !cancelled() && (${asked('macos')}) }}` };

const SYSTEMS_CALL = { description: 'all, windows, macos or linux. Linux runs whatever is asked for.', type: 'string', default: 'all' };

const SYSTEMS_BY_HAND = { description: 'The systems to run. Linux runs with each choice.', type: 'choice', options: ['all', 'windows', 'macos', 'linux'], default: 'all' };

const GATE_ENV = { NEEDS: '${{ toJSON(needs) }}', SYSTEMS: "${{ inputs.systems || 'linux' }}" };

const GATE_STEP = [
  `echo "$NEEDS" | jq -r 'to_entries[] | "\\(.key): \\(.value.result)"'`,
  'case "$SYSTEMS" in',
  `  linux) skipped='["merge-darwin", "merge-win32", "shard-darwin", "shard-win32"]' ;;`,
  `  windows) skipped='["merge-darwin", "shard-darwin"]' ;;`,
  `  macos) skipped='["merge-win32", "shard-win32"]' ;;`,
  "  *) skipped='[]' ;;",
  'esac',
  `if [ "$skipped" != '[]' ]; then`,
  '  echo "commit set: this run is for $SYSTEMS and does not judge the other systems; Windows and macOS run before a release"',
  'fi',
  `if echo "$NEEDS" | jq -e --argjson skipped "$skipped" 'to_entries | all(.value.result == "success" or (.value.result == "skipped" and (.key | IN($skipped[]))))' > /dev/null; then`,
  '  echo "commit set: PASS  every job this run asked for is green"',
  'else',
  `  echo "commit set: FAIL  a job is not green: $(echo "$NEEDS" | jq -r '[to_entries[] | select(.value.result != "success") | "\\(.key) \\(.value.result)"] | join(", ")')"`,
  '  exit 1',
  'fi',
];

const needsOf = (job: CiJob | undefined): string[] => [job?.needs ?? []].flat().sort();

function runProblems(ci: Ci, runs: Run[]): string[] {
  const problems: string[] = [];
  for (const system of SYSTEMS) if (runs.some((run) => run.system === system) && !runsFor(runs, 'pull_request').some((run) => run.system === system)) problems.push(`ci.yml: no run of ${system} in a pull request`);
  const nodes = (event: string) => runsFor(runs, event).filter((run) => run.system === 'linux').map((run) => run.node).sort();
  if (JSON.stringify(nodes('push')) !== JSON.stringify(['24', '24.0.0', 'newest'])) problems.push(`ci.yml: a push to main and a release's verify run Linux on Node ${nodes('push').join(', ') || 'nothing'}, not on 24, 24.0.0 and newest`);
  if (JSON.stringify(nodes('pull_request')) !== JSON.stringify(['24'])) problems.push(`ci.yml: a pull request runs Linux on Node ${nodes('pull_request').join(', ') || 'nothing'}, not on 24 alone`);
  if (JSON.stringify(ci.concurrency) !== JSON.stringify(CONCURRENCY)) problems.push('ci.yml: its concurrency is not one group per pull request that cancels its older run, and a group of its own for every other run');
  for (const run of runs.filter((r) => (SYSTEMS as readonly string[]).includes(r.system))) {
    if (!OS[run.system].test(run.os)) problems.push(`ci.yml: the run ${run.os} Node ${run.node} is named ${run.system}`);
    if (run.offline !== undefined && run.system !== 'linux') problems.push(`ci.yml: the run ${run.os} Node ${run.node} asks for a closed network, which only the shards of Linux close`);
  }
  return problems;
}

type Made = { build: CiJob; stepId: string; outputs: Record<string, unknown[]> };

function outputProblems({ build, stepId, outputs }: Made, system: string): string[] {
  const problems: string[] = [];
  for (const key of [`shards_${system}`, `runs_${system}`]) {
    if (build.outputs?.[key] !== `\${{ steps.${stepId}.outputs.${key} }}`) problems.push(`ci.yml: the build job does not give out ${key} of its matrix step`);
    if (!(key in outputs) || (outputs[key] ?? []).length === 0) problems.push(`ci.yml: ${key} is empty`);
  }
  return problems;
}

function shardProblems(shard: CiJob, system: string): string[] {
  const problems: string[] = [];
  if (!needsOf(shard).includes('build')) problems.push(`ci.yml: shard-${system} does not wait for the build`);
  if (shard.strategy?.matrix?.include !== `\${{ fromJSON(needs.build.outputs.shards_${system}) }}`) problems.push(`ci.yml: shard-${system} does not run the shards the plan has for ${system}`);
  if (shard['runs-on'] !== '${{ matrix.os }}') problems.push(`ci.yml: shard-${system} does not run on the system of its run`);
  if (shard.if !== SHARD_IF[system]) problems.push(shard.if === undefined ? `ci.yml: shard-${system} runs on every run` : `ci.yml: shard-${system} runs only if ${shard.if}`);
  const runsShard = (shard.steps ?? []).filter((s) => (s.run ?? '').includes('npm run test:shard -- ${{ matrix.shard }}/${{ matrix.of }}'));
  if (runsShard.length === 0 || runsShard.some((s) => s.env?.LAWCHECK_RECORD !== '${{ runner.temp }}/shard/attempt-${{ github.run_attempt }}')) problems.push(`ci.yml: shard-${system} does not run and record its shard`);
  const upload = (shard.steps ?? []).find((s) => s.uses?.startsWith('actions/upload-artifact@') && s.with?.name === 'shard-${{ matrix.os }}-${{ matrix.node }}-${{ matrix.shard }}-attempt-${{ github.run_attempt }}');
  if (upload?.if !== 'always()') problems.push(`ci.yml: shard-${system} does not upload its recording whatever its result`);
  const tried = (shard.steps ?? []).find((s) => (s.run ?? '').includes('tried-${{ matrix.shard }}'));
  if (tried?.if !== 'always()') problems.push(`ci.yml: shard-${system} does not leave the mark of its attempt whatever its result`);
  return problems;
}

function mergeStepProblems(merge: CiJob, system: string): string[] {
  const problems: string[] = [];
  const merged = (merge.steps ?? []).find((s) => /^node tests\/harness\/merge\.ts shards --system \$\{\{ matrix\.system \}\}( |$)/.test(s.run ?? ''));
  const download = (merge.steps ?? []).find((s) => s.uses?.startsWith('actions/download-artifact@') && s.with?.pattern === 'shard-${{ matrix.os }}-${{ matrix.node }}-*' && s.with?.path === 'shards');
  if (merged === undefined || download === undefined) problems.push(`ci.yml: merge-${system} does not judge the shards of its run as one run of its system`);
  const started = (merge.steps ?? []).find(isStartStep);
  if (started === undefined || !(merged?.run ?? '').includes(`--run-started "\${{ steps.${started.id}.outputs.at }}"`)) problems.push(`ci.yml: merge-${system} does not time its run from the run's own start, run_started_at of the API, or lets a failed call fail the merge`);
  return problems;
}

function mergeJobProblems(merge: CiJob, system: string): string[] {
  const problems: string[] = [];
  if (JSON.stringify(needsOf(merge)) !== JSON.stringify(['build', `shard-${system}`].sort())) problems.push(`ci.yml: merge-${system} waits for ${needsOf(merge).join(', ')}, not for the build and the shards of ${system} alone`);
  if (merge.if !== MERGE_IF[system]) problems.push(`ci.yml: merge-${system} does not run exactly when its run is not cancelled, so a failed shard goes unmerged or a cancelled run waits for its merge`);
  if (merge.strategy?.matrix?.include !== `\${{ fromJSON(needs.build.outputs.runs_${system}) }}`) problems.push(`ci.yml: merge-${system} does not merge each run of ${system}`);
  problems.push(...mergeStepProblems(merge, system));
  if (JSON.stringify(Object.entries(merge.permissions ?? {}).sort()) !== JSON.stringify([['actions', 'read'], ['contents', 'read']])) problems.push(`ci.yml: merge-${system} has permissions other than read of the contents and of the actions`);
  return problems;
}

function systemProblems(ci: Ci, made: Made, system: string): string[] {
  const problems = outputProblems(made, system);
  const shard = ci.jobs[`shard-${system}`];
  if (shard === undefined) return [...problems, `ci.yml: no job shard-${system}`];
  problems.push(...shardProblems(shard, system));
  const merge = ci.jobs[`merge-${system}`];
  if (merge === undefined) return [...problems, `ci.yml: no job merge-${system}`];
  return [...problems, ...mergeJobProblems(merge, system)];
}

function gateProblems(ci: Ci): string[] {
  const problems: string[] = [];
  for (const name of Object.keys(ci.jobs)) if (/^(shard|merge)(-|$)/.test(name) && !SYSTEMS.some((system) => name === `shard-${system}` || name === `merge-${system}`)) problems.push(`ci.yml: ${name} is no job of a system`);
  const gate = ci.jobs['commit-set'];
  if (gate === undefined) return [...problems, 'ci.yml: no job commit-set'];
  if (gate.if !== 'always()') problems.push('ci.yml: commit-set does not run when a job failed, was cancelled or skipped');
  const others = Object.keys(ci.jobs).filter((name) => name !== 'commit-set').sort();
  if (JSON.stringify(needsOf(gate)) !== JSON.stringify(others)) problems.push(`ci.yml: commit-set waits for ${needsOf(gate).join(', ')}, not for every other job`);
  const steps = gate.steps ?? [];
  if (steps.length !== 1 || JSON.stringify(steps[0]!.env) !== JSON.stringify(GATE_ENV) || JSON.stringify(commandLines(steps[0]!.run)) !== JSON.stringify(GATE_STEP)) problems.push('ci.yml: commit-set does not fail every job that is not green, but those of a system the run did not ask for');
  return problems;
}

function inputProblems(ci: Ci): string[] {
  const given = [ci.on?.workflow_call?.inputs, ci.on?.workflow_dispatch?.inputs];
  if (JSON.stringify(given) === JSON.stringify([{ systems: SYSTEMS_CALL }, { systems: SYSTEMS_BY_HAND }])) return [];
  return ['ci.yml: a release and a run started by hand do not ask for all three systems by default'];
}

// A release waits for the whole of ci.yml on all three systems before it packs or publishes, on the tag's own commit, which a called workflow checks out.
function releaseProblems(release: Release): string[] {
  const problems: string[] = [];
  const { verify, pack } = release.jobs;
  if (verify?.uses !== './.github/workflows/ci.yml' || verify.with?.systems !== 'all' || verify.if !== undefined) problems.push('release.yml: verify does not run ci.yml on all three systems');
  if (!needsOf(pack).includes('verify') || pack?.if !== undefined) problems.push('release.yml: pack does not wait for a green verify');
  return problems;
}

// Each system runs in the shards of the plan and is merged on its own: the build prints the matrix from tests/harness/shards.json, one shard job per system reads it, the merge of a system waits for that system's shards only, and the one required check waits for every job.
function ciProblems(ci: Ci, plan: Plan): string[] {
  const build = ci.jobs.build;
  const step = build?.steps?.find((s) => /^set -o pipefail\nnode tests\/harness\/shards\.ts matrix "\$RUNS" --event "\$EVENT" \| tee -a "\$GITHUB_OUTPUT"\n?$/.test(s.run ?? ''));
  if (step === undefined || step.id === undefined || step.env?.RUNS === undefined || step.env.EVENT !== '${{ github.event_name }}') return ['ci.yml: no step of the build job prints the matrix of tests/harness/shards.json from its RUNS and the event of the run'];
  const runs = JSON.parse(step.env.RUNS) as Run[];
  const { outputs, problems: planned } = matrix(plan, runs, 'push');
  const made: Made = { build: build!, stepId: step.id, outputs };
  return [
    ...planned.map((p) => `ci.yml: ${p}`),
    ...runProblems(ci, runs),
    ...SYSTEMS.flatMap((system) => systemProblems(ci, made, system)),
    ...gateProblems(ci),
    ...inputProblems(ci),
    ...continueOnErrorProblems('ci.yml', ci.jobs),
  ];
}

const ciFile = (): Ci => parse(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as Ci;

test('question 95: each of the three systems runs in the shards of tests/harness/shards.json, each system\'s merge waits for its own shards only, and the one required check waits for every job', () => {
  const ci = ciFile();
  const plan = readPlan();
  assert.deepEqual(ciProblems(ci, plan), []);
  const runs = JSON.parse(ci.jobs.build!.steps!.find((s) => s.id === 'matrix')!.env!.RUNS!) as Run[];
  for (const event of ['push', 'pull_request', 'workflow_dispatch', undefined]) {
    const { outputs, problems } = matrix(plan, runs, event);
    assert.deepEqual(problems, [], event);
    for (const system of SYSTEMS) {
      const count = plan.shards[system]!.length;
      const mine = runs.filter((run) => run.system === system && (event !== 'pull_request' || run.pull_request !== false));
      assert.ok(mine.length > 0, system);
      assert.deepEqual(outputs[`runs_${system}`], mine, `${system} on ${event}`);
      assert.deepEqual(outputs[`shards_${system}`], mine.flatMap((run) => Array.from({ length: count }, (_, i) => ({ ...run, shard: i + 1, of: count }))), `${system} on ${event}`);
    }
  }
});

test('question 95: a pull request runs Linux on Node 24 alone, a push to main and a release\'s verify run it on Node 24.0.0, 24 and the newest, and a new push cancels the older run of a pull request only', () => {
  const ci = ciFile();
  const plan = readPlan();
  const runs = JSON.parse(ci.jobs.build!.steps!.find((s) => s.id === 'matrix')!.env!.RUNS!) as Run[];
  const linux = (event: string) => (matrix(plan, runs, event).outputs.runs_linux as Run[]).map((run) => run.node);
  assert.deepEqual(linux('pull_request'), ['24']);
  for (const event of ['push', 'workflow_dispatch']) assert.deepEqual(linux(event), ['24', '24.0.0', 'newest'], event);
  for (const system of ['win32', 'darwin'] as const) for (const event of ['push', 'pull_request']) assert.deepEqual((matrix(plan, runs, event).outputs[`runs_${system}`] as Run[]).map((run) => run.node), ['24'], `${system} on ${event}`);
  // release.yml calls ci.yml on the push of a tag, so the event its verify sees is push.
  const release = parse(readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8')) as Release;
  assert.deepEqual(Object.keys(release.on), ['push']);
  assert.deepEqual(releaseProblems(release), []);
  for (const [edit, said] of [
    [(jobs: Release['jobs']) => { delete jobs.verify!.with; }, 'release.yml: verify does not run ci.yml on all three systems'],
    [(jobs: Release['jobs']) => { jobs.verify!.with = { systems: 'linux' }; }, 'release.yml: verify does not run ci.yml on all three systems'],
    [(jobs: Release['jobs']) => { jobs.pack!.if = 'always()'; }, 'release.yml: pack does not wait for a green verify'],
    [(jobs: Release['jobs']) => { delete jobs.pack!.needs; }, 'release.yml: pack does not wait for a green verify'],
  ] as const) {
    const changed = structuredClone(release);
    edit(changed.jobs);
    assert.deepEqual(releaseProblems(changed), [said]);
  }
  assert.deepEqual(ci.concurrency, CONCURRENCY);
});

test('question 95: a ci.yml that leaves a Node version out of main, runs more than Node 24 in a pull request, runs no Linux in one, cancels a run on main or does not pass the event is refused (control)', () => {
  const plan = readPlan();
  const changed = (edit: (ci: Ci) => void): string[] => { const ci = ciFile(); edit(ci); return ciProblems(ci, plan); };
  const env = (ci: Ci) => ci.jobs.build!.steps!.find((s) => s.id === 'matrix')!.env!;
  const runs = (ci: Ci, edit: (runs: Run[]) => Run[]) => { env(ci).RUNS = JSON.stringify(edit(JSON.parse(env(ci).RUNS!) as Run[])); };
  assert.deepEqual(changed((ci) => runs(ci, (all) => all.filter((run) => run.node !== 'newest'))), ["ci.yml: a push to main and a release's verify run Linux on Node 24, 24.0.0, not on 24, 24.0.0 and newest"]);
  assert.deepEqual(changed((ci) => runs(ci, (all) => all.filter((run) => run.node !== '24.0.0'))), ["ci.yml: a push to main and a release's verify run Linux on Node 24, newest, not on 24, 24.0.0 and newest"]);
  assert.deepEqual(changed((ci) => runs(ci, (all) => all.map((run) => (run.node === '24.0.0' ? { os: run.os, node: run.node, system: run.system } : run)))), ['ci.yml: a pull request runs Linux on Node 24, 24.0.0, not on 24 alone']);
  assert.deepEqual(changed((ci) => runs(ci, (all) => all.map((run) => (run.system === 'linux' ? { ...run, pull_request: false } : run)))), ['ci.yml: no run of linux in a pull request', 'ci.yml: a pull request runs Linux on Node nothing, not on 24 alone']);
  assert.deepEqual(changed((ci) => runs(ci, (all) => all.map((run) => (run.system === 'darwin' ? { ...run, pull_request: false } : run)))), ['ci.yml: no run of darwin in a pull request']);
  const cancels = 'ci.yml: its concurrency is not one group per pull request that cancels its older run, and a group of its own for every other run';
  assert.deepEqual(changed((ci) => { ci.concurrency = { ...CONCURRENCY, 'cancel-in-progress': true }; }), [cancels]);
  assert.deepEqual(changed((ci) => { ci.concurrency = { ...CONCURRENCY, group: 'ci-${{ github.ref }}' }; }), [cancels]);
  assert.deepEqual(changed((ci) => { delete ci.concurrency; }), [cancels]);
  const unpassed = ['ci.yml: no step of the build job prints the matrix of tests/harness/shards.json from its RUNS and the event of the run'];
  assert.deepEqual(changed((ci) => { delete env(ci).EVENT; }), unpassed);
  assert.deepEqual(changed((ci) => { env(ci).EVENT = 'push'; }), unpassed);
  assert.deepEqual(changed((ci) => { const step = ci.jobs.build!.steps!.find((s) => s.id === 'matrix')!; step.run = step.run!.replace(' --event "$EVENT"', ''); }), unpassed);
  assert.deepEqual(matrix(plan, (JSON.parse(env(ciFile()).RUNS!) as Run[]).map((run) => ({ ...run, pull_request: false })), 'pull_request').problems, SYSTEMS.map((system) => `no run of ${system} in a pull request`));
});

test('question 95: a ci.yml that drops the runs of a system, merges a system after another\'s shards, writes the shards by hand, or leaves a job out of the required check is refused (control)', () => {
  const plan = readPlan();
  const changed = (edit: (ci: Ci) => void): string[] => { const ci = ciFile(); edit(ci); return ciProblems(ci, plan); };
  const unstarted = (job: string) => `ci.yml: ${job} does not time its run from the run's own start, run_started_at of the API, or lets a failed call fail the merge`;
  const runsOf = (ci: Ci) => ci.jobs.build!.steps!.find((s) => s.id === 'matrix')!.env!;
  assert.deepEqual(changed((ci) => { const env = runsOf(ci); env.RUNS = JSON.stringify((JSON.parse(env.RUNS!) as Run[]).filter((run) => run.system !== 'win32')); }), ['ci.yml: no run of win32 per push', 'ci.yml: shards_win32 is empty', 'ci.yml: runs_win32 is empty']);
  assert.deepEqual(changed((ci) => { ci.jobs['merge-darwin']!.needs = ['build', 'shard-darwin', 'shard-win32']; }), ['ci.yml: merge-darwin waits for build, shard-darwin, shard-win32, not for the build and the shards of darwin alone']);
  assert.deepEqual(changed((ci) => { ci.jobs['shard-win32']!.strategy!.matrix!.include = [{ os: 'windows-latest', node: '24', system: 'win32', shard: 1, of: 1 }]; }), ['ci.yml: shard-win32 does not run the shards the plan has for win32']);
  assert.deepEqual(changed((ci) => { delete ci.jobs['merge-darwin']; ci.jobs['commit-set']!.needs = needsOf(ci.jobs['commit-set']).filter((n) => n !== 'merge-darwin'); }), ['ci.yml: no job merge-darwin']);
  assert.deepEqual(changed((ci) => { ci.jobs['commit-set']!.needs = needsOf(ci.jobs['commit-set']).filter((n) => n !== 'shard-darwin'); }), [`ci.yml: commit-set waits for ${needsOf(ciFile().jobs['commit-set']).filter((n) => n !== 'shard-darwin').join(', ')}, not for every other job`]);
  assert.deepEqual(changed((ci) => { delete ci.jobs['shard-darwin']!.if; }), ['ci.yml: shard-darwin runs on every run']);
  assert.deepEqual(changed((ci) => { ci.jobs['merge-darwin']!.if = '${{ !cancelled() }}'; }), ['ci.yml: merge-darwin does not run exactly when its run is not cancelled, so a failed shard goes unmerged or a cancelled run waits for its merge']);
  assert.deepEqual(changed((ci) => { ci.jobs['shard-linux']!.if = "inputs.systems == 'all'"; }), ["ci.yml: shard-linux runs only if inputs.systems == 'all'"]);
  assert.deepEqual(changed((ci) => { const step = ci.jobs['commit-set']!.steps![0]!; step.run = step.run!.replace('"shard-darwin"', '"shard-darwin", "shard-linux"'); }), ['ci.yml: commit-set does not fail every job that is not green, but those of a system the run did not ask for']);
  for (const when of ['success()', 'always()', undefined]) assert.deepEqual(changed((ci) => { ci.jobs['merge-win32']!.if = when; }), ['ci.yml: merge-win32 does not run exactly when its run is not cancelled, so a failed shard goes unmerged or a cancelled run waits for its merge'], `merge-win32 if ${when}`);
  assert.deepEqual(changed((ci) => { ci.jobs['commit-set']!.if = '${{ !cancelled() }}'; }), ['ci.yml: commit-set does not run when a job failed, was cancelled or skipped']);
  assert.deepEqual(changed((ci) => { ci.jobs['shard-darwin']!.if = "github.event_name == 'push'"; }), ["ci.yml: shard-darwin runs only if github.event_name == 'push'"]);
  assert.deepEqual(changed((ci) => { const run = ci.jobs['merge-win32']!.steps!.find((s) => s.name === 'The shards as one run')!; run.run = run.run!.replace(/ --run-started "[^"]*"/, ''); }), ["ci.yml: merge-win32 does not time its run from the run's own start, run_started_at of the API, or lets a failed call fail the merge"]);
  assert.deepEqual(changed((ci) => { ci.jobs['merge-darwin']!.steps = ci.jobs['merge-darwin']!.steps!.filter((s) => s.id !== 'started'); }), ["ci.yml: merge-darwin does not time its run from the run's own start, run_started_at of the API, or lets a failed call fail the merge"]);
  assert.deepEqual(changed((ci) => { const read = ci.jobs['merge-linux']!.steps!.find((s) => s.id === 'started')!; read.run = read.run!.replace(' || started=', ''); }), [unstarted('merge-linux')]);
  for (const added of ['exit 1', 'false', 'test -n "$started"', 'echo "at=$started" >> "$GITHUB_OUTPUT" && exit 1']) {
    assert.deepEqual(changed((ci) => { const read = ci.jobs['merge-darwin']!.steps!.find((s) => s.id === 'started')!; read.run = `${read.run!.trimEnd()}\n${added}\n`; }), [unstarted('merge-darwin')], `${added} after the fallback`);
    assert.deepEqual(changed((ci) => { const read = ci.jobs['merge-win32']!.steps!.find((s) => s.id === 'started')!; const [call, write] = commandLines(read.run); read.run = `${call}\n${added}\n${write}\n`; }), [unstarted('merge-win32')], `${added} between the fallback and the write`);
  }
  for (const [key, value] of [['shell', "bash -c 'exit 1' {0}"], ['working-directory', 'nowhere'], ['if', 'false']] as const) {
    assert.deepEqual(changed((ci) => { Object.assign(ci.jobs['merge-linux']!.steps!.find((s) => s.id === 'started')!, { [key]: value }); }), [unstarted('merge-linux')], `${key} on the run-start step`);
  }
  assert.deepEqual(changed((ci) => { ci.jobs['merge-linux']!.permissions = { contents: 'read', actions: 'read', checks: 'write' }; }), ['ci.yml: merge-linux has permissions other than read of the contents and of the actions']);
  assert.deepEqual(changed((ci) => { delete ci.jobs['merge-linux']!.permissions; }), ['ci.yml: merge-linux has permissions other than read of the contents and of the actions']);
});

test('question 95: continue-on-error on any job of ci.yml or any step of one is refused, and a literal false is not (control)', () => {
  const plan = readPlan();
  const changed = (edit: (ci: Ci) => void): string[] => { const ci = ciFile(); edit(ci); return ciProblems(ci, plan); };
  const reds = (what: string) => `${what} has continue-on-error, so GitHub reports its red as a success`;
  assert.deepEqual(changed((ci) => { ci.jobs['shard-linux']!['continue-on-error'] = true; }), [`ci.yml: ${reds('shard-linux')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs['shard-win32']!.steps!.find((s) => s.name?.startsWith('Shard '))!['continue-on-error'] = true; }), [`ci.yml: ${reds('step 5 of shard-win32 (Shard ${{ matrix.shard }} of ${{ matrix.of }})')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs['merge-darwin']!['continue-on-error'] = '${{ matrix.node != \'24\' }}'; }), [`ci.yml: ${reds('merge-darwin')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs['merge-linux']!.steps!.find((s) => s.name === 'The shards as one run')!['continue-on-error'] = true; }), [`ci.yml: ${reds('step 5 of merge-linux (The shards as one run)')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs['commit-set']!['continue-on-error'] = true; }), [`ci.yml: ${reds('commit-set')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs['commit-set']!.steps![0]!['continue-on-error'] = true; }), [`ci.yml: ${reds('step 1 of commit-set (Every job green)')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs.real!['continue-on-error'] = true; }), [`ci.yml: ${reds('real')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs.real!.steps!.find((s) => s.name === 'Two real repositories')!['continue-on-error'] = '${{ always() }}'; }), [`ci.yml: ${reds('step 4 of real (Two real repositories)')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs.plugin!['continue-on-error'] = true; }), [`ci.yml: ${reds('plugin')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs.workflows!.steps!.find((s) => s.name === 'actionlint')!['continue-on-error'] = true; }), [`ci.yml: ${reds('step 2 of workflows (actionlint)')}`]);
  assert.deepEqual(changed((ci) => { ci.jobs['shard-linux']!['continue-on-error'] = false; ci.jobs['commit-set']!.steps![0]!['continue-on-error'] = false; ci.jobs.real!['continue-on-error'] = false; }), []);
  const every = ciFile();
  for (const [name, job] of Object.entries(every.jobs)) {
    assert.equal(changed((ci) => { ci.jobs[name]!['continue-on-error'] = true; }).filter((p) => p.includes('continue-on-error')).length, 1, name);
    for (let i = 0; i < (job.steps ?? []).length; i++) assert.equal(changed((ci) => { ci.jobs[name]!.steps![i]!['continue-on-error'] = true; }).filter((p) => p.includes('continue-on-error')).length, 1, `step ${i + 1} of ${name}`);
  }
});

test('question 95: Linux runs the whole commit set per push, and Windows and macOS the files PLATFORM_TESTS names for them', () => {
  const all = setFiles('commit', groupDirs('commit', null)!);
  assert.deepEqual(perPushFiles('linux'), all);
  for (const system of ['win32', 'darwin'] as const) assert.deepEqual(perPushFiles(system), all.filter((f) => PLATFORM_TESTS.some((e) => e.file === f && e.systems.includes(system))));
});

test('question 95: balance spreads files by measured time, slowest first, and gives an unmeasured file the median', () => {
  assert.deepEqual(balance(['a', 'b', 'c', 'd'], { a: 90, b: 50, c: 40, d: 10 }, 2), [['a', 'd'], ['b', 'c']]);
  assert.deepEqual(balance(['a', 'b', 'x'], { a: 100, b: 10 }, 2), [['a', 'b'], ['x']]);
});

test('question 95: balance plans the wall time of shards that run several files at once, not the sum of their times, and lists each shard slowest first', () => {
  const ms = { a: 100, b: 60, c: 60, d: 50, e: 50 };
  const shards = balance(['a', 'b', 'c', 'd', 'e'], ms, 2, 2);
  assert.deepEqual(shards, [['a', 'd', 'e'], ['b', 'c']]);
  assert.deepEqual(shards.map((files) => wallOf(files, (f) => ms[f as keyof typeof ms], 2)), [100, 60]);
  assert.equal(wallOf(['a', 'b', 'c'], (f) => ms[f as keyof typeof ms], 2), 120);
});

test('question 95: the committed plan is what the planner makes from its own measurements: each file\'s cost in a shard and the slots of each system', () => {
  const plan = readPlan();
  for (const system of SYSTEMS) {
    const measured = plan.measured[system]!;
    assert.ok(measured.slots >= 1 && Object.keys(measured.cost).length > 0, system);
    assert.deepEqual(plan.shards[system], balance(perPushFiles(system), measured.cost, plan.shards[system]!.length, measured.slots), `${system}: node tests/harness/shards.ts plan writes another plan`);
    assert.equal(plannedWalls(plan, system).length, plan.shards[system]!.length);
  }
});

test('question 95: a file\'s cost is its time in the shard from node:test\'s summary of it, read from the recordings of that system only', () => {
  const root = '/home/runner/work/Lawcheck/Lawcheck/';
  const summary = (file: string, ms: number): Event => ({ type: 'test:summary', data: { file: `${root}${file}`, duration_ms: ms } });
  const dir = recorded([
    { meta: { system: 'linux', node: 'v24', root, slots: 3, shard: 1, of: 2, files: [], started: 0, ended: 1, status: 0 }, events: [summary('tests/unit/a.test.ts', 7_000.4), ok('tests/unit/a.test.ts', 'test 1: a'), summary('tests/unit/b.test.ts', 2_000)] },
    { meta: { system: 'win32', node: 'v24', root: 'D:\\a\\Lawcheck\\Lawcheck\\', slots: 3, shard: 2, of: 2, files: [], started: 0, ended: 1, status: 0 }, events: [{ type: 'test:summary', data: { file: 'D:\\a\\Lawcheck\\Lawcheck\\tests\\unit\\a.test.ts', duration_ms: 50_000 } }] },
  ]);
  try {
    const linux = measureShards(dir, 'linux');
    assert.deepEqual(linux.cost, { 'tests/unit/a.test.ts': 7_000, 'tests/unit/b.test.ts': 2_000 });
    assert.equal(linux.slots, 3);
    assert.deepEqual(measureShards(dir, 'win32').cost, { 'tests/unit/a.test.ts': 50_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Every way to start the suite, so a new job that runs it another way does not stay inside unseen.
const SUITE = /npm (run )?(test|t|nightly|gate)\b|tests\/run\.ts/;

test('test 1607: only a pull request runs the listed test files inside their own process; a push to main, a release, a CI run by hand and the Nightly run every test on the built program', () => {
  const lines = Object.values(ciFile().jobs).flatMap((job) => (job.steps ?? []).flatMap((s) => commandLines(s.run))).filter((line) => SUITE.test(line));
  assert.equal(lines.length, 4);
  for (const line of lines) assert.ok(line.endsWith("npm run test:shard -- ${{ matrix.shard }}/${{ matrix.of }}${{ github.event_name != 'pull_request' && ' --started' || '' }}"), line);
  const nightly = parse(readFileSync(join(ROOT, '.github', 'workflows', 'nightly.yml'), 'utf8')) as Ci & { env: Record<string, string> };
  assert.equal(nightly.env[STARTED_VARIABLE], '1');
  // env -i and docker start a command with nothing of the job's environment but what the line passes on.
  const cut = Object.values(nightly.jobs).flatMap((job) => job.steps ?? []).map((s) => s.run ?? '').filter((run) => SUITE.test(run) && /env -i|docker run/.test(run));
  assert.equal(cut.length, 5);
  for (const run of cut) assert.ok(run.includes(`${STARTED_VARIABLE}="$${STARTED_VARIABLE}"`) || run.includes(` -e ${STARTED_VARIABLE} `), run);
});
