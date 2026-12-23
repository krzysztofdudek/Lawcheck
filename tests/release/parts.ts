import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chosenTests, holding, ID } from '../harness/chosen.ts';
import { SEED } from '../numbers.ts';
import { groupDirs, ROOT, setFiles } from '../harness/sets.ts';
import { readPlan } from '../harness/shards.ts';

export const SYSTEMS = { 'ubuntu-latest': 'Linux', 'windows-latest': 'Windows', 'macos-latest': 'macOS' } as const;
export type Os = keyof typeof SYSTEMS;

// One machine of the gate. run is a line that bash and PowerShell read alike, since each system starts it in its own shell.
export interface Part {
  job: string;
  name: string;
  os: Os;
  run: string;
  // Runs with no network but a loopback device.
  offline?: true;
  // The shard of the commit set this part records, and its system as Node names it.
  shard?: number;
  system?: string;
  // The test files it runs, for the check of the input tests.
  files?: string[];
}

// changed is a commit and faults are ids of tests/sabotage/list.json; each narrows the planted faults, for a branch in work.
export interface Chosen { jobs: string; tests: string; os: string; changed?: string; faults?: string }

const NONE: Chosen = { jobs: '', tests: '', os: 'all' };
export const narrowed = ({ jobs, tests, os, changed = '', faults = '' }: Chosen): boolean => jobs !== '' || tests !== '' || (os !== '' && os !== 'all') || changed !== '' || faults !== '';

export const version = (): string => (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
const runner = (group: string, targets: string[] = []): string => ['node tests/run.ts nightly --group', group, ...targets].join(' ');
const group = (name: string): string[] => setFiles('nightly', groupDirs('nightly', name)!);

// Test 249 writes 4 GiB and test 248 150,000 files, so the container needs about 6 GB of free disk.
function limits(name: string, memory: string, targets: string): Part {
  const free = `test "$(docker run --rm node:24 df -k --output=avail /tmp | tail -1)" -ge 6000000 || { echo "::error::the limits need about 6 GB of free disk"; exit 1; }`;
  const held = `--network none -m ${memory} --memory-swap ${memory} --cpus 2 --tmpfs /full:size=8m,mode=1777 -e LAWCHECK_FULL_DISK=/full`;
  const mine = '--user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/w" -w /w -e LAWCHECK_ONLY -e LAWCHECK_TOOL_STARTED';
  return { job: 'limits', name: `limits, ${name}`, os: 'ubuntu-latest', run: `${free}\ndocker run --rm ${held} ${mine} node:24 ${runner('limits')} ${targets}`, files: group('limits') };
}

// Each git runs for about 4 minutes, so each has a machine, and the other files run beside them.
const GITS: [string, string, string[]][] = [
  ['Ubuntu 22.04', 'buildpack-deps:jammy-scm', ['ownership', 'own-build']],
  ['Debian 12', 'buildpack-deps:bookworm-scm', ['upgrade']],
  ['Ubuntu 24.04', 'buildpack-deps:noble-scm', ['ci-recipes']],
  ['Debian sid', 'buildpack-deps:sid-scm', ['install']],
];

function environments(): Part[] {
  return GITS.map(([system, image, beside]) => {
    const files = ['git', ...beside].map((name) => `tests/environments/${name}.nightly.test.ts`);
    return { job: 'environments', name: `environments, git of ${system}`, os: 'ubuntu-latest', run: `LAWCHECK_GIT_IMAGE=${image} ${runner('environments', files)}`, files };
  });
}

// A file runs its properties one after another, each for 2 minutes, so the longest files are spread over the machines. The seed stands in the command: a part run again meets the same cases, and its line is the one that repeats them.
const SEEDS = [['glob', 'law', 'git-states', 'rules'], ['contents', 'answer', 'arguments', 'names']];

function seeds(seed: string): Part[] {
  return SEEDS.map((names, i) => {
    const files = names.map((name) => `tests/properties/${name}.nightly.test.ts`);
    return { job: 'seeds', name: `new seeds ${i + 1}/${SEEDS.length}`, os: 'ubuntu-latest', offline: true, run: `LAWCHECK_SEED=${seed} ${runner('properties', files)}`, files };
  });
}

// LAWCHECK_ONLY narrows no shard, so a run of chosen tests takes the commit set whole, on one machine for each system.
function commitSet(os: Os, system: 'win32' | 'darwin', tests: string): Part[] {
  const files = setFiles('commit', groupDirs('commit', null)!);
  if (tests !== '') return [{ job: 'commit', name: `${SYSTEMS[os]}, chosen tests`, os, run: 'npm test -- --started', files }];
  const count = readPlan().shards[system]!.length;
  return Array.from({ length: count }, (_, i) => ({ job: 'commit', name: `${SYSTEMS[os]} ${i + 1}/${count}`, os, run: `npm run test:shard -- ${i + 1}/${count} --started`, shard: i + 1, system, files }));
}

// The machines that share the planted faults, so that the longest takes a few minutes. The account runs a limited number of jobs at once.
export const FAULT_MACHINES = 7;
const faultIds = (faults: string): string[] => faults.split(/[ ,]+/).filter(Boolean);

// What tests/run.ts gives the tests of a nightly run. A machine that starts the runner of the faults itself gives the same, so each fault meets its test as in a run of the whole list.
const AS_NIGHTLY = `LAWCHECK_SPEED=nightly LAWCHECK_SEED=${SEED}`;

// The first machine of a whole run starts the faults through their test file, which also holds the tests of the runner itself, so those run once.
function planted({ tests, changed = '', faults = '' }: Chosen): Part[] {
  const whole: Omit<Part, 'name' | 'run'> = { job: 'sabotage', os: 'ubuntu-latest', offline: true };
  const files = group('sabotage');
  if (tests !== '') return [{ ...whole, name: 'planted faults', run: runner('sabotage'), files }];
  const narrow = [...(changed === '' ? [] : ['--changed', changed]), ...faultIds(faults)];
  const count = faults === '' ? FAULT_MACHINES : Math.max(1, Math.min(FAULT_MACHINES, faultIds(faults).length));
  return Array.from({ length: count }, (_, i): Part => {
    const share = `${i + 1}/${count}`;
    const name = `planted faults ${share}`;
    if (narrow.length === 0 && i === 0) return { ...whole, name, run: `LAWCHECK_FAULT_PART=${share} ${runner('sabotage')}`, files };
    return { ...whole, name, run: [AS_NIGHTLY, 'node tests/sabotage/run.ts --part', share, ...narrow].join(' ') };
  });
}

const AGENTS = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex', copilot: '@github/copilot' };

// A new user's first steps with the package itself: alone, then over the last release.
function install(os: Os): Part {
  const file = `npm install --global --no-audit --no-fund ./package/lawcheck-${version()}.tgz`;
  const steps = `node tests/environments/published.ts ${version()}`;
  const run = `${file} && ${steps} && npm uninstall --global lawcheck && npm install --global --no-audit --no-fund lawcheck@latest && ${file} && ${steps}`;
  return { job: 'install', name: `the package on ${SYSTEMS[os]}`, os, run };
}

const everywhere = Object.keys(SYSTEMS) as Os[];

// Every part of a whole run. The order is the order GitHub starts them in, so the long ones come before the short ones.
export function parts(seed = '0', tests = '', faults: Pick<Chosen, 'changed' | 'faults'> = {}): Part[] {
  return [
    { job: 'papers', name: 'papers', os: 'ubuntu-latest', run: 'node tests/release/papers.ts' },
    limits('30 rules that hang, and 150,000 files', '2g', "'test 248' 'test 251'"),
    limits('the time of all rules', '2g', "'test 1640'"),
    ...commitSet('windows-latest', 'win32', tests),
    ...commitSet('macos-latest', 'darwin', tests),
    ...['heavy', 'light', 'pair'].map((part): Part => ({ job: 'beside', name: `beside the last release, ${part}`, os: 'ubuntu-latest', run: `node tests/real/beside/run.ts --candidate ./package/lawcheck-${version()}.tgz --part ${part}` })),
    ...seeds(seed),
    ...planted({ ...NONE, ...faults, tests }),
    ...environments(),
    ...everywhere.map((os): Part => ({ job: 'deadlines', name: `shipped deadlines on ${SYSTEMS[os]}`, os, run: runner('deadlines'), files: group('deadlines') })),
    limits('all the others', '1g', "--skip 'test 248' --skip 'test 251' --skip 'test 1640'"),
    ...everywhere.map(install),
    ...Object.entries(AGENTS).map(([agent, program]): Part => ({ job: 'plugin', name: `the plugin in ${agent}`, os: 'ubuntu-latest', run: `npm install --global ${program}@latest && node tests/harness/agent-install.ts ${agent} . --program ./package/lawcheck-${version()}.tgz` })),
  ];
}

export function chosenParts(chosen: Chosen = NONE, seed = '0'): Part[] {
  const jobs = chosen.jobs === '' ? null : chosen.jobs.split(',');
  return parts(seed, chosen.tests, chosen).filter((part) => (jobs === null || jobs.includes(part.job)) && (chosen.os === '' || chosen.os === 'all' || part.os === chosen.os));
}

// Both inputs reach the command line of a part, so nothing but a commit and ids of the list passes.
function faultProblems({ jobs, tests, changed = '', faults = '' }: Chosen): string[] {
  if (changed === '' && faults === '') return [];
  const listed = new Set((JSON.parse(readFileSync(join(ROOT, 'tests', 'sabotage', 'list.json'), 'utf8')) as { id: string }[]).map((entry) => entry.id));
  return [
    ...(jobs === 'sabotage' && tests === '' ? [] : ['changed and faults narrow the planted faults alone: name jobs=sabotage and no tests']),
    ...(changed === '' || /^[0-9a-f]{7,40}$/.test(changed) ? [] : [`changed: '${changed}' is not a commit hash`]),
    ...faultIds(faults).filter((id) => !listed.has(id) || !/^[\w.-]+$/.test(id)).map((id) => `faults: no entry of tests/sabotage/list.json has the id '${id}'`),
    ...(faults === '' || faultIds(faults).length > 0 ? [] : ['faults: it names no id']),
  ];
}

// A name that matches nothing would leave a part or a test out of the run without a red.
export function inputProblems(chosen: Chosen): string[] {
  const all = parts('0', chosen.tests);
  const names = [...new Set(all.map((part) => part.job))];
  const jobs = chosen.jobs === '' ? [] : chosen.jobs.split(',');
  const unknown = jobs.filter((job) => !names.includes(job)).map((job) => `jobs: there is no job '${job}'; name any of ${names.join(',')}, comma separated with no spaces`);
  if (unknown.length > 0) return unknown;
  const faults = faultProblems(chosen);
  if (faults.length > 0) return faults;
  const taken = chosenParts(chosen);
  const idle = jobs.filter((job) => !taken.some((part) => part.job === job)).map((job) => `os: the job ${job} has no part on ${chosen.os}`);
  const ids = chosenTests(chosen.tests);
  if (chosen.tests === '') return idle;
  if (ids.length === 0) return [...idle, 'tests: it names no test id'];
  if (jobs.length === 0) return [...idle, 'tests: name the jobs that hold the tests too, with -f jobs=<job>,<job>'];
  const wrong = ids.filter((id) => !ID.test(id)).map((id) => `tests: '${id}' is not a test id, such as test 251, R-73 or S2-5`);
  const held = (job: string, id: string): boolean => holding([...new Set(taken.filter((part) => part.job === job).flatMap((part) => part.files ?? []))], id).length > 0;
  const real = ids.filter((id) => ID.test(id));
  const lost = real.filter((id) => !jobs.some((job) => held(job, id))).map((id) => `tests: no chosen job holds a test named ${id}`);
  const empty = jobs.filter((job) => !real.some((id) => held(job, id))).map((job) => `tests: the job ${job} holds none of ${ids.join(', ')}`);
  return [...idle, ...wrong, ...lost, ...empty];
}

export const chosenInputs = (): Chosen => ({ jobs: process.env.LAWCHECK_JOBS ?? '', tests: process.env.LAWCHECK_ONLY ?? '', os: process.env.LAWCHECK_OS ?? '', changed: process.env.LAWCHECK_CHANGED ?? '', faults: process.env.LAWCHECK_FAULTS ?? '' });

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = inputProblems(chosenInputs());
  for (const problem of problems) process.stdout.write(`::error::${problem}\n`);
  if (problems.length > 0) process.exit(1);
  const seed = String(Math.floor(Math.random() * 2 ** 32));
  const matrix = chosenParts(chosenInputs(), seed).map(({ files, ...part }) => part);
  process.stdout.write(`parts=${JSON.stringify(matrix)}\n`);
}
