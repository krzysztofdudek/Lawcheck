import { realpathSync as realMain } from 'node:fs';
import { readFileSync, writeFileSync, globSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedSince, said as saidChosen } from './changed.ts';
import { build, copyWorkingTree, linkShared, runTests, tempDir } from '../gate/copy.ts';
import { readTap, verdictOf, type Verdict } from '../gate/tap.ts';
import { namePattern, readSource } from '../guard/source.ts';
import { STARTED_VARIABLE } from '../harness/inside.ts';
import { balance, readPlan } from '../harness/shards.ts';

export type Entry = { id: string; promise: string; file: string; find: string; replace: string; killedBy: string };
export type Outcome = { entry: Entry; result: 'killed' | 'SURVIVED' | 'error'; detail: string };

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FIELDS = ['id', 'promise', 'file', 'find', 'replace', 'killedBy'] as const;

export function readEntries(text: string): Entry[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) throw new Error('the list is not a JSON array');
  const ids = new Set<string>();
  return parsed.map((raw, i) => {
    const entry = raw as { [k: string]: unknown };
    for (const field of FIELDS) {
      if (typeof entry[field] !== 'string' || entry[field] === '') throw new Error(`entry ${i + 1} has no ${field}`);
    }
    if (ids.has(entry.id as string)) throw new Error(`the id '${entry.id}' is used twice`);
    if (entry.find === entry.replace) throw new Error(`entry '${entry.id}' replaces its text with itself`);
    ids.add(entry.id as string);
    return entry as unknown as Entry;
  });
}

// The tests of a file by its text: a list of many entries asks for the same files once for each.
const read = new Map<string, ReturnType<typeof readSource>['tests']>();

function testsIn(text: string): ReturnType<typeof readSource>['tests'] {
  const known = read.get(text) ?? readSource(text).tests;
  read.set(text, known);
  return known;
}

// A nightly file is taken only for a test no other file holds: the fault has to turn red what runs on every push.
export function findTest(dir: string, id: string): string | null {
  const files = globSync('tests/**/*.test.ts', { cwd: dir }).sort();
  for (const file of files.sort((a, b) => Number(a.endsWith('.nightly.test.ts')) - Number(b.endsWith('.nightly.test.ts')))) {
    const path = file.replace(/\\/g, '/');
    if (testsIn(readFileSync(join(dir, path), 'utf8')).some((t) => t.id === id || (t.dynamic && namePattern(t.id, true).test(id)))) return path;
  }
  return null;
}

function whyRed(tap: string): string {
  const lines = tap.split('\n');
  const at = lines.findIndex((line) => /^ *not ok \d+ /.test(line));
  const shown = (at < 0 ? lines.slice(-30) : lines.slice(at, at + 30)).map((line) => (line.length > 300 ? `${line.slice(0, 300)}...` : line));
  return shown.join('\n').trimEnd();
}

function said(verdict: Verdict): string {
  return verdict === 'did not run' ? 'did not run' : `is ${verdict}`;
}

export function count(text: string, find: string): number {
  return text.split(find).length - 1;
}

// What the build of a broken copy costs beside the two runs of its test.
const BUILD_MS = 3_000;
// Entries measured on GitHub's machines at 10 s and more, on 2026-12-23. The time of a test on unbroken code says little of them: a broken copy often waits for a limit.
const SLOW_MS: Record<string, number> = {
  'project-one-at-a-time': 123_500,
  'gen-name-on-disk': 75_800,
  'gen-assume-unchanged-unseen': 57_100,
  'guard-group-calls': 36_000,
  'gen-waivers-off-still-read': 34_800,
  'ended-rule-hears-nothing': 32_000,
  'guard-runner-count': 31_500,
  'gen-answer-that-is-no-list': 31_500,
  'usage-why-reworded': 28_100,
  'project-limit': 25_600,
  'project-hang': 25_300,
  'project-place': 14_300,
  'explain-tree-arguments': 13_400,
  'rate-limit-not-asked-again': 13_200,
  'ci-off-with-a-service': 13_000,
  'idle-thread-holds': 11_800,
  'check-strict-arguments': 11_800,
  'gen-tree-without-a-path': 11_200,
  'prime-no-reviewer': 10_700,
  'request-goes-out-again-without-the-wait': 10_400,
  'project-turn': 10_100,
};

// The entries of one of the machines that share the list. Each entry is on one of them, whatever the measured times are: they only even the machines out.
export function partOf(entries: Entry[], part: number, of: number): Entry[] {
  const measured = Object.entries(readPlan().measured.linux?.tests ?? {});
  const ms: Record<string, number> = {};
  for (const { id, killedBy } of entries) {
    const times = measured.filter(([key]) => `${key.slice(key.indexOf(' > ') + 3)}:`.startsWith(`${killedBy.split(':')[0]!}:`)).map(([, time]) => time);
    const known = SLOW_MS[id] ?? (times.length > 0 ? BUILD_MS + 2 * Math.max(...times) : undefined);
    if (known !== undefined) ms[id] = known;
  }
  const mine = new Set(balance(entries.map((entry) => entry.id), ms, of)[part - 1]);
  return entries.filter((entry) => mine.has(entry.id));
}

export interface Tools {
  copyWorkingTree(root: string, dir: string): void;
  linkShared(root: string, dir: string): void;
  build(dir: string): { ok: boolean; output: string };
  runTests(dir: string, file: string, patterns: RegExp[]): { tap: string; status: number | null };
}

const REAL: Tools = { copyWorkingTree, linkShared, build, runTests };

interface Sabotaging {
  dir: string;
  tools: Tools;
  outcomes: Outcome[];
  baseline: Map<string, Verdict>;
  baselineTap: Map<string, string>;
  dirty: boolean;
}

const tail = (output: string, lines: number): string => output.trimEnd().split('\n').slice(-lines).join('\n');

function baselineOf(r: Sabotaging, entry: Entry, testFile: string, pattern: RegExp): Verdict {
  if (!r.baseline.has(entry.killedBy)) {
    if (r.dirty) {
      const again = r.tools.build(r.dir);
      if (!again.ok) throw new Error(`the copy does not build again after the earlier break was undone:\n${tail(again.output, 20)}`);
      r.dirty = false;
    }
    const first = r.tools.runTests(r.dir, testFile, [pattern]).tap;
    r.baseline.set(entry.killedBy, verdictOf(readTap(first), pattern));
    r.baselineTap.set(entry.killedBy, first);
  }
  return r.baseline.get(entry.killedBy)!;
}

function readOriginal(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function brokenRun(r: Sabotaging, entry: Entry, testFile: string, pattern: RegExp): Outcome {
  r.dirty = true;
  const broken = r.tools.build(r.dir);
  if (!broken.ok) return { entry, result: 'error', detail: `the broken code does not build:\n${tail(broken.output, 5)}` };
  const verdict = verdictOf(readTap(r.tools.runTests(r.dir, testFile, [pattern]).tap), pattern);
  if (verdict === 'red') return { entry, result: 'killed', detail: `'${entry.killedBy}' is red` };
  return { entry, result: 'SURVIVED', detail: `'${entry.killedBy}' ${said(verdict)} with the break in place` };
}

function tryEntry(r: Sabotaging, entry: Entry): Outcome {
  const fail = (detail: string): Outcome => ({ entry, result: 'error', detail });
  const testFile = findTest(r.dir, entry.killedBy);
  if (!testFile) return fail(`no test is named '${entry.killedBy}'`);
  const pattern = namePattern(entry.killedBy, false);
  const before = baselineOf(r, entry, testFile, pattern);
  if (before !== 'green') return fail(`'${entry.killedBy}' ${said(before)} on the unbroken code, so its red would prove nothing${before === 'red' ? `\n${whyRed(r.baselineTap.get(entry.killedBy)!)}` : ''}`);
  const path = join(r.dir, entry.file);
  const original = readOriginal(path);
  if (original === null) return fail(`${entry.file} does not exist`);
  const hits = count(original, entry.find);
  if (hits !== 1) return fail(`its find text occurs ${hits} times in ${entry.file}, not once`);
  writeFileSync(path, original.replace(entry.find, () => entry.replace));
  try {
    return brokenRun(r, entry, testFile, pattern);
  } finally {
    writeFileSync(path, original);
  }
}

const LOGGED: Record<Outcome['result'], (o: Outcome) => string> = {
  error: (o) => `error     ${o.entry.id}: ${o.detail}`,
  killed: (o) => `killed    ${o.entry.id}`,
  SURVIVED: (o) => `SURVIVED  ${o.entry.id}`,
};

export function sabotage(root: string, entries: Entry[], log: (line: string) => void = () => {}, tools: Tools = REAL): Outcome[] {
  const tmp = tempDir('sabotage');
  try {
    tools.copyWorkingTree(root, tmp.dir);
    tools.linkShared(root, tmp.dir);
    const clean = tools.build(tmp.dir);
    if (!clean.ok) throw new Error(`the unbroken copy does not build:\n${tail(clean.output, 20)}`);
    const r: Sabotaging = { dir: tmp.dir, tools, outcomes: [], baseline: new Map(), baselineTap: new Map(), dirty: false };
    for (const entry of entries) {
      const outcome = tryEntry(r, entry);
      r.outcomes.push(outcome);
      log(LOGGED[outcome.result](outcome));
    }
    return r.outcomes;
  } finally {
    tmp.done();
  }
}

export function renderSabotage(outcomes: Outcome[]): string {
  const lines = ['| Entry | Promise | Break | Test | Result |', '|---|---|---|---|---|'];
  for (const o of outcomes) lines.push(`| ${o.entry.id} | ${o.entry.promise} | ${o.entry.file} | ${o.entry.killedBy.replace(/\|/g, '\\|')} | ${o.result}${o.result === 'killed' ? '' : `: ${o.detail.split('\n')[0]}`} |`);
  const bad = outcomes.filter((o) => o.result !== 'killed');
  for (const o of bad) if (o.detail.includes('\n')) lines.push('', `${o.entry.id}:`, o.detail);
  lines.push('', bad.length === 0
    ? `sabotage: PASS  every one of ${outcomes.length} breaks turned its test red`
    : `sabotage: FAIL  ${bad.length} of ${outcomes.length} breaks did not turn their test red: ${bad.map((o) => o.entry.id).join(', ')}`);
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] !== undefined && realMain(process.argv[1]) === import.meta.filename) {
  const argv = process.argv.slice(2);
  let list = join(ROOT, 'tests', 'sabotage', 'list.json');
  let root = ROOT;
  const only: string[] = [];
  let base: string | null = null;
  let part: [number, number] | null = null;
  const usage = 'usage: node tests/sabotage/run.ts [--list <file>] [--root <dir>] [--started] [--changed <base>] [--part <n>/<of>] [<entry id>...]';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if ((arg === '--list' || arg === '--root') && argv[i + 1]) {
      if (arg === '--list') list = resolvePath(argv[++i]!);
      else root = resolvePath(argv[++i]!);
      continue;
    }
    if (arg === '--changed' && argv[i + 1]) {
      base = argv[++i]!;
      continue;
    }
    const split = arg === '--part' ? /^([1-9]\d*)\/([1-9]\d*)$/.exec(argv[i + 1] ?? '') : null;
    if (split && Number(split[1]) <= Number(split[2])) {
      part = [Number(split[1]), Number(split[2])];
      i++;
      continue;
    }
    if (arg === '--started') {
      process.env[STARTED_VARIABLE] = '1';
      continue;
    }
    if (arg.startsWith('--')) {
      process.stderr.write(`sabotage: unknown argument '${arg}'\n${usage}\n`);
      process.exit(2);
    }
    only.push(arg);
  }
  try {
    const all = readEntries(readFileSync(list, 'utf8'));
    const unknown = only.filter((id) => !all.some((e) => e.id === id));
    if (unknown.length) throw new Error(`no entry has the id ${unknown.map((id) => `'${id}'`).join(', ')}`);
    let entries = only.length ? all.filter((e) => only.includes(e.id)) : all;
    if (base !== null) {
      const chosen = changedSince({ root, base, list: relative(root, list).replace(/\\/g, '/'), findTest }, entries);
      process.stdout.write(`${saidChosen(chosen, base)}\n`);
      entries = chosen.run;
    }
    if (part !== null) {
      entries = partOf(entries, ...part);
      process.stdout.write(`sabotage: part ${part.join('/')}: ${entries.map((e) => e.id).join(' ') || 'no entry'}\n`);
    }
    if (entries.length === 0 && (base !== null || part !== null)) {
      process.stdout.write('sabotage: PASS  nothing to run\n');
      process.exit(0);
    }
    const outcomes = sabotage(root, entries, (line) => process.stderr.write(`${line}\n`));
    const text = renderSabotage(outcomes);
    process.stdout.write(text);
    process.exit(outcomes.every((o) => o.result === 'killed') ? 0 : 1);
  } catch (error) {
    process.stderr.write(`sabotage: could not run: ${(error as Error).message}\n`);
    process.exit(2);
  }
}
