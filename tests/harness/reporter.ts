import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOWEST_SHOWN, slowBudget, TEST_BUDGET_MS } from '../numbers.ts';
import { INVARIANTS } from './invariants.ts';
import { promiseOf, testIds } from './promises.ts';
import { chosenTests, idPattern } from './chosen.ts';
import { loadInputs } from '../contract/spec-map.ts';
import { tieProblems } from '../contract/tie.ts';
import { COMMIT_GROUPS, NIGHTLY_GROUPS, setFiles } from './sets.ts';
import { applies, HARNESS, PLATFORM_SKIPS } from './skips.ts';
import { ALONE, aloneLine, lateMessage, messageOf, readMark } from './alone.ts';
import type { Alone, Late } from './alone.ts';
import { addPrograms, none, programsLine } from './programs.ts';
import type { Programs } from './programs.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLOSING = 'if the promise changed, the change says so in tests/weakenings.md, and the suite guard checks the row (tests/README.md)';

interface Failed {
  name: string;
  file: string;
  error: any;
  second?: string;
}

const where = (file: string | undefined) => (file ? relative(ROOT, file.startsWith('file:') ? fileURLToPath(file) : file).split('\\').join('/') : '?');

// node:test fails a test file whose process ended before it reported as a whole, with only "test failed"; its error keeps the signal or the exit code of that process.
function processEnd(error: any, oomKills: number | null): string {
  if (error?.code !== 'ERR_TEST_FAILURE') return '';
  if (typeof error.signal === 'string') {
    const oom = error.signal === 'SIGKILL' && oomKills !== null && oomKills > 0 ? `, and memory.events of this cgroup counts ${oomKills} ${oomKills === 1 ? 'process' : 'processes'} the kernel killed for lack of memory` : '';
    return `: ${error.signal} ended the process of the test file${oom}`;
  }
  if (error.failureType === 'testCodeFailure' && typeof error.exitCode === 'number' && error.exitCode !== 0) return `: the process of the test file exited with ${error.exitCode}`;
  return '';
}

// The kernel counts in memory.events every process of a cgroup it killed for lack of memory, as in a container at its memory limit. The count is the cgroup's total for its whole life, so a run reports the kills since it started.
export function oomKills(proc = '/proc/self/cgroup', root = '/sys/fs/cgroup'): number | null {
  try {
    const own = /^0::(\/.*)$/m.exec(readFileSync(proc, 'utf8'))?.[1];
    if (own === undefined) return null;
    const found = /^oom_kill (\d+)$/m.exec(readFileSync(join(root, own, 'memory.events'), 'utf8'));
    return found === null ? null : Number(found[1]);
  } catch {
    return null;
  }
}

export function killsSince(read: () => number | null): () => number | null {
  const before = read();
  return () => {
    const now = read();
    return before === null || now === null ? null : Math.max(0, now - before);
  };
}

function clip(text: string, lines: number): string[] {
  const all = text.split('\n');
  const kept = all.slice(0, lines).map((line) => (line.length > 300 ? line.slice(0, 300) + '...' : line));
  if (all.length > lines) kept.push(`... ${all.length - lines} more lines`);
  return kept;
}

const quote = (s: string) => JSON.stringify(s);
const shell = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

// Only the failure of the file itself gets the line, not the failures of its tests.
function staysLine(failed: Failed, stays: Map<string, string>): string[] {
  const stayed = where(failed.name) === where(failed.file) ? stays.get(failed.file) : undefined;
  return stayed === undefined ? [] : [`stays    ${stayed}`];
}

function block(failed: Failed, { seeds, stays }: Tally, oomKills: number | null): string[] {
  const ids = testIds(failed.name);
  const file = where(failed.file);
  const message = messageOf(failed.error) + processEnd(failed.error, oomKills);
  const head = ids.length > 0 ? ids.join(', ') : failed.name.slice(0, 80);
  const out: string[] = [];
  const rerun = `rerun    npm run t -- ${ids.length > 0 ? shell(ids[0]!) : file}`;
  const missing = /^could not run: (.*)/s.exec(message);
  if (missing !== null) {
    out.push(`RED      ${head}  ${file}`, `could not run  ${clip(missing[1]!, 3).join(' ')}`, rerun);
    return out;
  }
  out.push(`RED      ${head}  ${file}`);
  if (ids.length === 0) out.push(`promise  none: the name "${failed.name.slice(0, 120)}" carries no test number, promise or finding id`);
  for (const id of ids) {
    const promised = promiseOf(id);
    out.push(promised !== null ? `promise  ${promised.where}: ${quote(promised.text)}` : id.startsWith('I-') ? `promise  ${id} is not in design/promises.md` : `promise  ${id}: what this test expects`);
  }
  const broke = /^(harness-[a-z0-9]+): /.exec(message);
  if (broke !== null && INVARIANTS[broke[1]!]) out.push(`broke    ${broke[1]}: ${INVARIANTS[broke[1]!]}`);
  const got = clip(message, 14);
  out.push(`got      ${got[0]}`, ...got.slice(1).map((line) => `         ${line}`));
  out.push(...staysLine(failed, stays));
  if (failed.second !== undefined) out.push(`alone    ${failed.second}`);
  const counter = /Counterexample: (.*)/.exec(message);
  const seed = /seed: (-?\d+)/.exec(message)?.[1] ?? seeds.get(failed.file);
  if (seed !== undefined) out.push(`input    seed ${seed}${counter ? `, shrunk to ${counter[1]}` : ''}`);
  out.push(rerun, CLOSING);
  return out;
}

export type System = 'linux' | 'darwin' | 'win32';

export interface RunOptions {
  system: System;
  started: number | null;
  target: number;
  // The ids a narrowed run chose, each of which must be among the names that ran.
  chosen?: string[];
  // Only a live run reads its own cgroup, once its events have ended; a merge of recorded shards runs elsewhere.
  oomKills?: () => number | null;
  // The first run of a round of tests/run.ts: a test the harness let pass with the late mark is not counted yet, since the runner runs it once more alone after the run. Elsewhere such a test is red unless the events hold its green second run.
  late?: boolean;
}

export interface Verdict {
  text: string;
  red: boolean;
  late: Late[];
}

// The failed tests under each file's describes and tests that have not ended yet: node reports a test before whatever holds it.
export type Held = Map<string, (Failed & { level: number })[]>;

// The comparison of the checkout runs after the tests of a file, in a hook of the harness, so node names tests/harness/tool.ts for its failure; its message names the file whose tests changed it.
function checkoutChange(error: any): Failed | null {
  const name = /^harness-8: the tests of (\S+) changed the Lawcheck checkout/.exec(messageOf(error))?.[1];
  return name === undefined ? null : { name, file: join(ROOT, name), error };
}

// The failures that become final with this event. A test inside a describe is one of its own, named by its describe when it carries no id; a test inside a test fails that test, which stands for it. A describe is a failure of its own when it fails for more than its tests, or when none of them is known here, as node gives a test the file that declares it.
export function failuresOf(held: Held, type: string, data: any): Failed[] {
  const level: number = data.nesting ?? 0;
  const waiting = held.get(data.file) ?? [];
  const inside = waiting.filter((one) => one.level > level);
  const { type: kind, error } = data.details ?? {};
  const mine: Failed[] = [];
  if (type === 'test:fail' && kind === 'suite') mine.push(...inside.filter((one) => one.error?.failureType !== 'cancelledByParent').map((one) => ({ ...one, name: testIds(one.name).length > 0 ? one.name : `${data.name} > ${one.name}` })));
  const told = kind === 'suite' && error?.failureType === 'subtestsFailed' && mine.length > 0;
  if (type === 'test:fail' && data.skip === undefined && data.todo === undefined && !told) mine.push(checkoutChange(error) ?? { name: data.name, file: data.file, error });
  const rest = waiting.filter((one) => one.level <= level);
  held.set(data.file, level === 0 ? rest : [...rest, ...mine.map((one) => ({ ...one, level }))]);
  return level === 0 ? mine : [];
}

type Here = (platform: Parameters<typeof applies>[0]) => boolean;

// What a run's events add up to, read one event at a time.
interface Tally {
  failed: Failed[];
  times: { ms: number; name: string; file: string }[];
  files: Set<string>;
  seeds: Map<string, string>;
  stays: Map<string, string>;
  skips: string[];
  unlistedSkips: string[];
  passed: { file: string; name: string }[];
  unseen: Set<{ id: string; name: RegExp }>;
  counts: { passed: number; failed: number; skipped: number; todo: number; late: number };
  alone: Map<string, Alone>;
  marks: Map<string, { name: string; took: number; budget: number }>;
  tops: Set<string>;
  held: Held;
  programs: Programs | null;
}

function tallyOf(chosen: string[]): Tally {
  return {
    failed: [],
    times: [],
    files: new Set(),
    seeds: new Map(),
    stays: new Map(),
    skips: [],
    unlistedSkips: [],
    passed: [],
    unseen: new Set(chosen.map((id) => ({ id, name: new RegExp(idPattern(id).slice(1, -1)) }))),
    counts: { passed: 0, failed: 0, skipped: 0, todo: 0, late: 0 },
    alone: new Map(),
    marks: new Map(),
    tops: new Set(),
    held: new Map(),
    programs: null,
  };
}

function takeOutput(tally: Tally, data: any): void {
  const message = String(data.message ?? '');
  const seen = /^seed (-?\d+)$/m.exec(message);
  if (seen !== null && data.file) tally.seeds.set(data.file, seen[1]!);
  const stayed = /^stays [^:]+: (.*)$/m.exec(message);
  if (stayed !== null && data.file) tally.stays.set(data.file, stayed[1]!);
  for (const m of message.matchAll(/^skip (.*)$/gm)) tally.skips.push(`${m[1]}  ${where(data.file)}`);
}

function takeTop(tally: Tally, type: string, data: any): void {
  const { counts } = tally;
  if (data.file) tally.files.add(data.file);
  const fileItself = data.file !== undefined && (data.name === data.file || data.name.split('\\').join('/') === where(data.file));
  if (fileItself && type === 'test:pass') return;
  if (data.skip !== undefined) counts.skipped++;
  else if (data.todo !== undefined) counts.todo++;
  else if (type === 'test:pass') {
    counts.passed++;
    if (data.file) tally.tops.add(`${data.file}\0${data.name}`);
  }
  tally.times.push({ ms: data.details?.duration_ms ?? 0, name: data.name, file: data.file });
}

function takeResult(tally: Tally, type: string, data: any, here: Here): void {
  if (data.todo === undefined) for (const one of tally.unseen) if (one.name.test(String(data.name))) tally.unseen.delete(one);
  for (const failure of failuresOf(tally.held, type, data)) {
    if (failure.file) tally.files.add(failure.file);
    tally.failed.push(failure);
    tally.counts.failed++;
  }
  if (data.details?.type === 'suite') return;
  if (type === 'test:pass' && data.skip === undefined && data.todo === undefined && data.file) tally.passed.push({ file: where(data.file), name: data.name });
  if (unlistedSkip(data, here)) tally.unlistedSkips.push(`${where(data.file)} > ${data.name}`);
  if (data.nesting === 0) takeTop(tally, type, data);
}

function unlistedSkip(data: any, here: Here): boolean {
  if ((data.skip === undefined && data.todo === undefined) || !data.file) return false;
  return !PLATFORM_SKIPS.some((e) => e.file === where(data.file) && e.test === data.name && e.part === 'the whole test' && here(e.platform));
}

function take(tally: Tally, event: { type: string; data: any }, here: Here): void {
  const data = event.data ?? {};
  // With --repeat every round records its own second run: a red one stays, whatever a later round says.
  if (event.type === ALONE) {
    const key = `${data.file}\0${data.name}`;
    if (tally.alone.get(key)?.passed !== false) tally.alone.set(key, data as Alone);
  }
  else if (event.type === 'test:diagnostic') {
    const programs = tally.programs ?? none();
    if (addPrograms(programs, data.message)) tally.programs = programs;
    const mark = data.file ? readMark(data.message) : null;
    if (mark !== null) tally.marks.set(`${data.file}\0${mark.name}`, mark);
  } else if (event.type === 'test:stdout' || event.type === 'test:stderr') takeOutput(tally, data);
  else if (event.type === 'test:pass' || event.type === 'test:fail') takeResult(tally, event.type, data, here);
}

// A test the harness let pass with the late mark: in a round's first run it waits for its run alone; elsewhere its recorded run alone decides it, and with none it is red.
function settleLate(tally: Tally, firstRun: boolean): { late: Late[]; slow: string[] } {
  const { counts } = tally;
  const late: Late[] = [];
  const slow: string[] = [];
  for (const [key, mark] of tally.marks) {
    if (!tally.tops.has(key)) continue;
    const file = key.slice(0, key.indexOf('\0'));
    const second = tally.alone.get(key);
    if (firstRun) {
      late.push({ file, name: mark.name, took: mark.took, budget: mark.budget });
      counts.passed--;
      counts.late++;
    } else if (second?.passed) slow.push(aloneLine(second, where));
    else {
      counts.passed--;
      counts.failed++;
      tally.failed.push({ name: mark.name, file, error: { message: lateMessage(mark) }, second: second === undefined ? 'no second run alone is recorded, so the time past its budget stays red' : (second.error ?? '').split('\n')[0]!.slice(0, 300) });
      const at = tally.passed.findIndex((p) => p.file === where(file) && p.name === mark.name);
      if (at >= 0) tally.passed.splice(at, 1);
    }
  }
  return { late, slow };
}

function headLines(tally: Tally, options: RunOptions): string[] {
  const { counts } = tally;
  const total = counts.passed + counts.failed + counts.skipped + counts.todo + counts.late;
  const parts = [`${counts.passed} passed`, `${counts.failed} failed`];
  if (counts.late > 0) parts.push(`${counts.late} past ${counts.late === 1 ? 'its' : 'their'} budget, to run once more alone`);
  if (counts.skipped > 0) parts.push(`${counts.skipped} skipped`);
  if (counts.todo > 0) parts.push(`${counts.todo} todo`);
  const lines: string[] = [];
  const started = options.started;
  const took = started !== null && Number.isFinite(started) && started > 0 ? Date.now() - started : null;
  lines.push(`ran ${tally.files.size} test files, ${total} tests: ${parts.join(', ')}${took === null ? '' : `, in ${(took / 1000).toFixed(1)} s`}`);
  const target = options.target;
  if (took !== null && target > 0 && took > target) lines.push(`past the target of ${target / 1000} s for this speed (tests/numbers.ts)`);
  if (tally.programs !== null) lines.push(programsLine(tally.programs));
  for (const [file, seed] of tally.seeds) lines.push(`seed ${seed}  ${where(file)}`);
  for (const skip of tally.skips) lines.push(`skipped ${skip}`);
  return lines;
}

function slowestLines(times: Tally['times'], system: System): string[] {
  times.sort((a, b) => b.ms - a.ms);
  if (times.length === 0) return [];
  const lines = ['', 'slowest'];
  for (const t of times.slice(0, SLOWEST_SHOWN)) lines.push(`${String(Math.round(t.ms)).padStart(8)} ms  ${t.name.slice(0, 90)}  ${where(t.file)}`);
  const unlisted = times.filter((t) => t.ms > TEST_BUDGET_MS / 5 && slowBudget(`${where(t.file)} > ${t.name}`, system) === null);
  if (unlisted.length > 0) {
    lines.push('', `past a fifth of TEST_BUDGET_MS with no entry in SLOW_TESTS for ${system}`);
    for (const t of unlisted) lines.push(`${String(Math.round(t.ms)).padStart(8)} ms  ${where(t.file)} > ${t.name}`);
  }
  return lines;
}

function tieLines(passed: Tally['passed'], here: Here): string[] {
  if (process.env.LAWCHECK_TIE !== '1') return [];
  const speed = process.env.LAWCHECK_SPEED === 'nightly' ? 'nightly' : 'commit';
  const dirs = [...new Set(Object.values(speed === 'nightly' ? NIGHTLY_GROUPS : COMMIT_GROUPS).flat())];
  const excused = PLATFORM_SKIPS.filter((e) => e.part === 'the whole test' && e.file !== HARNESS && here(e.platform)).map((e) => ({ file: e.file, name: e.test }));
  const ran = passed.filter((p) => !excused.some((e) => e.file === p.file && e.name === p.name));
  const problems = tieProblems(loadInputs(new URL('../../', import.meta.url), 0), setFiles(speed, dirs), ran, excused);
  if (problems.length === 0) return [];
  return ['', 'RED      the run-time tie of question 79', 'promise  design/decisions.md, decision 79: a test number, a promise or a finding is covered only by a test that ran and passed in this run', ...problems.slice(0, 20).map((p) => `got      ${p}`), CLOSING];
}

// What turns a run red besides a failed test: a skip with no entry, a chosen test that did not run, and the run-time tie.
function redLines(tally: Tally, here: Here): string[] {
  const lines: string[] = [];
  if (tally.unlistedSkips.length > 0) {
    lines.push('', 'RED      a test was skipped or marked todo with no whole-test entry in PLATFORM_SKIPS for this system', 'promise  design/decisions.md, decision 79: a skip is a platform reason in the list of tests/harness/skips.ts', ...tally.unlistedSkips.map((u) => `got      ${u}`));
  }
  // A file counts as holding a test when it quotes the id, so only the names that ran show that a chosen test was among them.
  if (tally.unseen.size > 0) {
    lines.push('', 'RED      a chosen test did not run, so this run does not show it', ...[...tally.unseen].map((one) => `got      no test named ${one.id} ran`));
  }
  lines.push(...tieLines(tally.passed, here));
  return lines;
}

// The verdict on a whole run: what a plain run exits with, and what the merge of a system's shards is held to.
export async function judgeRun(source: AsyncIterable<{ type: string; data: any }>, options: RunOptions): Promise<Verdict> {
  const tally = tallyOf(options.chosen ?? []);
  const here: Here = (platform) => (platform === 'root' ? applies(platform) : platform === options.system);
  for await (const event of source) take(tally, event, here);
  const { late, slow } = settleLate(tally, options.late === true);
  const lines = [...headLines(tally, options), ...slowestLines(tally.times, options.system)];
  if (slow.length > 0) lines.push('', 'slow under load: past the budget in the run, green once more alone', ...slow);
  for (const one of late) lines.push('', `LATE     ${testIds(one.name).join(', ') || one.name.slice(0, 80)}  ${where(one.file)}`, `got      ${lateMessage(one)}`, '         it failed nothing else, so it runs once more alone after this run if the run is otherwise green, and that run decides');
  const kills = tally.failed.length > 0 ? (options.oomKills?.() ?? null) : null;
  for (const f of tally.failed) lines.push('', ...block(f, tally, kills));
  const red = redLines(tally, here);
  lines.push(...red);
  return { text: lines.join('\n') + '\n', red: tally.counts.failed > 0 || red.length > 0, late };
}

// tests/run.ts names the chosen tests, and the file for the verdict of a round's first run, in the query of this module's address: node loads a reporter in the runner's process alone, while every test file gets a copy of the environment, and a test that judges a run of its own would read the list there.
export default async function* reporter(source: AsyncIterable<{ type: string; data: any }>): AsyncGenerator<string> {
  const query = new URL(import.meta.url).searchParams;
  const chosen = chosenTests(query.get('chosen') ?? '');
  const first = query.get('verdict');
  const started = Number(process.env.LAWCHECK_STARTED);
  const verdict = await judgeRun(source, { system: process.platform as System, started: Number.isFinite(started) && started > 0 ? started : null, target: Number(process.env.LAWCHECK_TARGET_MS), chosen, oomKills: killsSince(oomKills), late: first !== null });
  if (first !== null) writeFileSync(first, JSON.stringify({ red: verdict.red, late: verdict.late }));
  if (verdict.red) process.exitCode = 1;
  yield verdict.text;
}
