import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COMMIT_TARGET_MS, LOOP_TARGET_MS, SEED, SLOW_TESTS, TEST_BUDGET_MS, testBudget } from './numbers.ts';
import type { Speed } from './numbers.ts';
import { chosenTests, everyTestFile, holding, ID, idPattern } from './harness/chosen.ts';
import { COMMIT_GROUPS, EMPTY_GROUPS, groupDirs, NIGHTLY_GROUPS, perPushFiles, perPushTests, ROOT, SERIAL_DIRS, setFiles, TESTS } from './harness/sets.ts';
import type { System } from './harness/sets.ts';
import { readPlan } from './harness/shards.ts';
import { runRound } from './harness/alone.ts';
import { STARTED_VARIABLE } from './harness/inside.ts';

const REPORTER = pathToFileURL(join(TESTS, 'harness', 'reporter.ts')).href;
const HARNESS = pathToFileURL(join(TESTS, 'harness', 'tool.ts')).href;
const RECORDER = pathToFileURL(join(TESTS, 'harness', 'record.ts')).href;
const USAGE = 'usage: node tests/run.ts <loop|commit|nightly> [--group <name> | --shard <i>/<n>] [--repeat <n>] [--shuffle[=<seed>]] [--started] [--skip <test id>]... [<test id or source file>...]';

function fail(message: string): never {
  process.stderr.write(`${message}\n${USAGE}\n`);
  process.exit(2);
}

function couldNotRun(missing: string): never {
  process.stdout.write(`could not run: ${missing}\n`);
  process.exit(1);
}

function testFiles(speed: 'commit' | 'nightly', group: string | null): string[] {
  const dirs = groupDirs(speed, group);
  if (dirs === null) fail(`no group ${group} in the ${speed} set; the groups are ${Object.keys(speed === 'nightly' ? NIGHTLY_GROUPS : COMMIT_GROUPS).join(', ')}`);
  return setFiles(speed, dirs);
}

interface Parsed {
  speed: Speed;
  group: string | null;
  repeat: number;
  skips: string[];
  shuffle: string | null;
  // Every run of the tool is the built program, also in the files that tests/harness/inside.ts runs inside.
  started: boolean;
  targets: string[];
  shard: { index: number; count: number } | null;
}

type Options = Omit<Parsed, 'speed'>;

// The options that take the next word as their value.
const VALUED = new Map<string, (value: string | undefined, into: Options) => void>([
  ['--group', (value, into) => {
    if (value === undefined) fail('--group takes a name');
    into.group = value;
  }],
  ['--repeat', (value, into) => {
    if (value === undefined || !/^[1-9]\d*$/.test(value)) fail('--repeat takes a whole number from 1');
    into.repeat = Number(value);
  }],
  ['--shard', (value, into) => {
    const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value ?? '');
    if (m === null || Number(m[1]) > Number(m[2])) fail('--shard takes <i>/<n>, with i from 1 to n');
    into.shard = { index: Number(m[1]), count: Number(m[2]) };
  }],
  ['--skip', (value, into) => {
    if (value === undefined || !ID.test(value)) fail('--skip takes a test id');
    into.skips.push(value.replace(/^tests /, 'test '));
  }],
]);

function options(rest: string[]): Options {
  const into: Options = { group: null, repeat: 1, shard: null, shuffle: null, started: false, targets: [], skips: [] };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    const valued = VALUED.get(arg);
    if (valued !== undefined) valued(rest[++i], into);
    else if (arg === '--shuffle' || /^--shuffle=\d+$/.test(arg)) into.shuffle = arg === '--shuffle' ? String(Math.floor(Math.random() * 2 ** 31)) : arg.slice('--shuffle='.length);
    else if (arg === '--started') into.started = true;
    else if (arg.startsWith('--')) fail(`unknown option ${arg}`);
    else into.targets.push(arg);
  }
  return into;
}

function parse(argv: string[]): Parsed {
  const [speed, ...rest] = argv;
  if (speed !== 'loop' && speed !== 'commit' && speed !== 'nightly') fail(speed === undefined ? 'name a speed' : `unknown speed ${speed}`);
  const { group, repeat, shard, targets, skips, ...read } = options(rest);
  let shuffle = read.shuffle;
  if (speed === 'loop' && group !== null) fail('--group belongs to the commit and nightly sets');
  const ordered = process.env.LAWCHECK_ORDER_SEED;
  if (shuffle === null && ordered !== undefined && /^\d+$/.test(ordered)) shuffle = ordered;
  if (shard !== null && (speed !== 'commit' || group !== null || targets.length > 0 || repeat > 1)) fail('--shard splits the whole commit set, with no group, target or --repeat');
  return { speed, group, repeat, shuffle, targets, shard, skips, started: read.started };
}

function changedFiles(): string[] {
  const git = (args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const tracked = git(['diff', '--name-only', '-z', 'HEAD']).split('\0');
    const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0');
    return [...new Set([...tracked, ...untracked])].filter((path) => path !== '').sort();
  } catch (error) {
    couldNotRun(`git cannot read this checkout, so the loop cannot tell what changed (${String((error as { stderr?: unknown }).stderr ?? error).trim()}); name the files instead: npm run t -- src/<file>.ts`);
  }
}

function readMap(): Record<string, string[]> {
  return JSON.parse(readFileSync(join(TESTS, 'map.json'), 'utf8')) as Record<string, string[]>;
}

interface Plan {
  files: string[];
  patterns: string[];
  notes: string[];
}

function shardPlan(shard: { index: number; count: number }): Plan {
  const planned = readPlan().shards[process.platform];
  if (planned === undefined || planned.length !== shard.count) fail(`tests/harness/shards.json plans ${planned?.length ?? 'no'} shards for ${process.platform}, not ${shard.count}`);
  const files = planned[shard.index - 1]!;
  const system = process.platform as System;
  const perPush = perPushFiles(system);
  const stray = files.filter((file) => !perPush.includes(file));
  if (stray.length > 0) fail(`tests/harness/shards.json names ${stray.join(', ')} in shard ${shard.index}, which is not a test file of the per-push set of ${process.platform}`);
  const selected = perPushTests(system, files);
  const exact = (name: string): string => `/^${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$/`;
  return { files, patterns: selected === null ? [] : selected.map(exact), notes: [] };
}

type Planning = Plan & { found: Set<string>; mapped: (path: string) => string[] | undefined };

function addId(target: string, sets: string[], into: Planning): void {
  const id = target.replace(/^tests /, 'test ');
  const held = holding(sets, id);
  if (held.length === 0) fail(`no test file holds a test named ${id}`);
  for (const file of held) into.found.add(file);
  into.patterns.push(idPattern(id));
}

// What one named target adds to the plan: a test id, a folder of tests, a test file, or a file the map names.
function addTarget(target: string, sets: string[], parsed: Parsed, into: Planning): void {
  if (ID.test(target)) return addId(target, sets, into);
  const path = target.split('\\').join('/').replace(/^\.\//, '');
  if (path.startsWith('tests/') && existsSync(join(ROOT, path)) && statSync(join(ROOT, path)).isDirectory()) {
    const inside = sets.filter((file) => file.startsWith(`${path.replace(/\/$/, '')}/`));
    if (inside.length === 0) fail(`no test file of this set is under ${path}`);
    for (const file of inside) into.found.add(file);
  } else if (path.endsWith('.test.ts')) {
    if (!existsSync(join(ROOT, path))) fail(`no test file ${path}`);
    into.found.add(path);
  } else if (into.mapped(path) !== undefined) {
    for (const file of into.mapped(path)!) if (parsed.speed !== 'loop' ? sets.includes(file) : true) into.found.add(file);
  } else if (path.startsWith('src/')) fail(`tests/map.json has no entry for ${path}`);
  else into.notes.push(`no tests are mapped to ${path}`);
}

function plan(parsed: Parsed): Plan {
  if (parsed.shard !== null) return shardPlan(parsed.shard);
  const notes: string[] = [];
  const sets = parsed.speed === 'loop' ? [...testFiles('commit', null), ...testFiles('nightly', null)] : testFiles(parsed.speed, parsed.group);
  let targets = parsed.targets;
  if (parsed.speed === 'loop' && targets.length === 0) {
    targets = changedFiles();
    notes.push(targets.length === 0 ? 'git diff names no file' : `git diff names ${targets.join(', ')}`);
  }
  if (targets.length === 0) return { files: sets, patterns: [], notes };
  let map: Record<string, string[]> | null = null;
  const into = { files: [], patterns: [], notes, found: new Set<string>(), mapped: (path: string) => (map ??= readMap())[path] };
  for (const target of targets) addTarget(target, sets, parsed, into);
  return { files: [...into.found].sort(), patterns: into.patterns, notes };
}

// The intersection of what a step runs and the tests LAWCHECK_ONLY names: node ORs its name patterns, so the step's own ids cannot stay beside the chosen ones.
function narrow(planned: Plan, only: string[], skips: string[]): Plan & { wanted: string[] } {
  const every = everyTestFile();
  for (const id of only) {
    if (!ID.test(id)) fail(`LAWCHECK_ONLY names '${id}', which is not a test id`);
    if (holding(every, id).length === 0) fail(`no test file holds a test named ${id}, which LAWCHECK_ONLY names`);
  }
  const inStep = only.filter((id) => (planned.patterns.length === 0 || planned.patterns.includes(idPattern(id))) && !skips.includes(id));
  const files = planned.files.filter((file) => inStep.some((id) => holding([file], id).length > 0));
  const wanted = inStep.filter((id) => holding(files, id).length > 0);
  return { files, patterns: wanted.map(idPattern), notes: planned.notes, wanted };
}

function newerThanBuild(): boolean {
  const built = join(ROOT, 'dist', 'cli.js');
  if (!existsSync(built) || !existsSync(join(ROOT, 'dist', 'grammars'))) return true;
  const at = statSync(built).mtimeMs;
  const stack = [join(ROOT, 'src')];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (statSync(path).mtimeMs > at) return true;
    }
  }
  return false;
}

function build(): void {
  if (!newerThanBuild()) return;
  process.stdout.write('build: src/ is newer than dist/\n');
  const npm = process.env.npm_execpath;
  const result = npm ? spawnSync(process.execPath, [npm, 'run', 'build'], { cwd: ROOT, stdio: 'inherit' }) : spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) couldNotRun('the build failed');
}

function describe(parsed: Parsed): string {
  if (parsed.shard !== null) return `shard ${parsed.shard.index} of ${parsed.shard.count} of the commit set on ${process.platform}`;
  return parsed.group === null ? `the ${parsed.speed} set` : `group ${parsed.group} of the ${parsed.speed} set`;
}

// A run with no test file: fine when a narrowed run chose none here, a loop or a target found none, or sets.ts declares the set empty; red otherwise.
function runNothing(parsed: Parsed, narrowed: boolean, what: string): void {
  if (narrowed) {
    process.stdout.write(`${what}: none of the chosen tests is in this part of the run, 0 tests\n`);
    return;
  }
  const empty = EMPTY_GROUPS[parsed.speed as 'commit' | 'nightly'];
  const declared = parsed.speed !== 'loop' && parsed.targets.length === 0 && (parsed.group === null ? groupDirs(parsed.speed, null)!.length > 0 && Object.keys(parsed.speed === 'nightly' ? NIGHTLY_GROUPS : COMMIT_GROUPS).every((g) => empty.includes(g)) : empty.includes(parsed.group));
  if (parsed.speed !== 'loop' && parsed.targets.length === 0 && !declared) {
    process.stdout.write(`${what}: no test files, and tests/harness/sets.ts does not declare it empty\n`);
    process.exit(1);
  }
  process.stdout.write(`${what}: no test files to run, 0 tests${declared ? ' (declared empty in tests/harness/sets.ts)' : ''}\n`);
}

// The words node takes after the base of every round, and the recording's events file, if the run is recorded.
function nodeArgs(parsed: Parsed, run: { files: string[]; patterns: string[]; slots: number }): { args: string[]; events: string | null; tag: string } {
  const { files, patterns, slots } = run;
  // The large limits share one container of 1 GB, so their files run one at a time; Node takes this flag only on its command line, never from NODE_OPTIONS.
  const serial = files.some((file) => SERIAL_DIRS.some((dir) => file.startsWith(`tests/${dir}/`)) && file.endsWith('.nightly.test.ts'));
  const args = [
    '--test-reporter-destination=stdout',
    ...(serial ? ['--test-concurrency=1'] : []),
    ...patterns.map((p) => `--test-name-pattern=${p}`),
    ...parsed.skips.map((id) => `--test-skip-pattern=${idPattern(id)}`),
  ];
  if (parsed.shard !== null && !serial) args.push(`--test-concurrency=${slots}`);
  const recording = process.env.LAWCHECK_RECORD ? resolve(process.env.LAWCHECK_RECORD) : null;
  const tag = parsed.shard === null ? 'whole' : String(parsed.shard.index);
  const events = recording === null ? null : join(recording, `events-${tag}.jsonl`);
  if (recording !== null) {
    mkdirSync(recording, { recursive: true });
    args.push(`--test-reporter=${RECORDER}`, `--test-reporter-destination=${events}`);
  }
  args.push(...files);
  return { args, events, tag };
}

function runEnv(parsed: Parsed, narrowed: boolean, patterns: string[], seed: string): NodeJS.ProcessEnv {
  const all = parsed.targets.length === 0 && parsed.group === null && parsed.shard === null;
  const target = narrowed ? null : parsed.speed === 'loop' ? LOOP_TARGET_MS : parsed.speed === 'commit' && all ? COMMIT_TARGET_MS : null;
  const whole = parsed.speed !== 'loop' && all && patterns.length === 0;
  const env: NodeJS.ProcessEnv = { ...process.env, LAWCHECK_SPEED: parsed.speed, LAWCHECK_SEED: seed, LAWCHECK_TARGET_MS: target === null ? '' : String(target), LAWCHECK_TIE: whole ? '1' : '', LAWCHECK_SHUFFLE: parsed.shuffle ?? '' };
  if (parsed.started) env[STARTED_VARIABLE] = '1';
  // A test that starts this runner itself must run all it names, whatever the run around it chose.
  delete env.LAWCHECK_ONLY;
  return env;
}

function runRounds(parsed: Parsed, narrowed: (Plan & { wanted: string[] }) | null, { files, patterns }: { files: string[]; patterns: string[] }, began: number): boolean {
  const seed = process.env.LAWCHECK_SEED ?? String(SEED);
  process.stdout.write(`${describe(parsed)}: ${files.length} test files, seed ${seed}${parsed.repeat > 1 ? `, ${parsed.repeat} times` : ''}\n`);
  if (parsed.started) process.stdout.write('every run of the tool is the started program\n');
  if (parsed.shuffle !== null) process.stdout.write(`order seed ${parsed.shuffle}\nrerun with --shuffle=${parsed.shuffle}\n`);
  const slowest = Math.max(testBudget(''), ...Object.keys(SLOW_TESTS).map((key) => testBudget(key)));
  const base = ['--test', `--import=${HARNESS}`, `--test-timeout=${slowest + TEST_BUDGET_MS}`];
  const reporter = (verdict: string): string => `${REPORTER}?${narrowed === null ? '' : `chosen=${encodeURIComponent(narrowed.wanted.join(','))}&`}verdict=${encodeURIComponent(verdict)}`;
  const slots = Math.max(1, availableParallelism() - 1);
  const { args, events, tag } = nodeArgs(parsed, { files, patterns, slots });
  const env = runEnv(parsed, narrowed !== null, patterns, seed);
  let failed = false;
  const where = (file: string): string => relative(ROOT, file).split('\\').join('/');
  for (let round = 1; round <= parsed.repeat; round++) {
    if (parsed.repeat > 1) process.stdout.write(`round ${round} of ${parsed.repeat}\n`);
    const roundEnv = { ...env, LAWCHECK_STARTED: String(round === 1 ? began : Date.now()) };
    if (runRound({ first: (verdict) => [...base, `--test-reporter=${reporter(verdict)}`, ...args], base, env: roundEnv, events, write: (text) => process.stdout.write(text), where, cwd: ROOT })) failed = true;
  }
  if (events !== null) {
    const meta = { system: process.platform, node: process.version, root: ROOT, slots, shard: parsed.shard?.index ?? 1, of: parsed.shard?.count ?? 1, files, started: began, ended: Date.now(), status: failed ? 1 : 0 };
    writeFileSync(join(dirname(events), `meta-${tag}.json`), `${JSON.stringify(meta, null, 2)}\n`);
  }
  return failed;
}

function main(): void {
  const began = Date.now();
  const parsed = parse(process.argv.slice(2));
  if (parsed.speed === 'loop') build();
  const only = chosenTests(process.env.LAWCHECK_ONLY ?? '');
  if (only.length > 0 && parsed.shard !== null) fail('LAWCHECK_ONLY does not narrow a shard');
  const planned = plan(parsed);
  const narrowed = only.length > 0 ? narrow(planned, only, parsed.skips) : null;
  const { files, patterns, notes } = narrowed ?? planned;
  for (const note of notes) process.stdout.write(`${note}\n`);
  if (narrowed !== null) process.stdout.write(`LAWCHECK_ONLY narrows this run to ${only.join(', ')}\n`);
  if (files.length === 0) return runNothing(parsed, narrowed !== null, describe(parsed));
  process.exit(runRounds(parsed, narrowed, { files, patterns }, began) ? 1 : 0);
}

main();
