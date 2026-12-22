import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Build } from './builds.ts';
import { answerOf, besideEachOther, costs, megabytes, sameEachTime } from './judge.ts';
import type { Allowed, Judged, Row } from './judge.ts';
import { measure } from './measure.ts';
import type { Measured } from './measure.ts';
import { forget, GUAVA, NEWTONSOFT, T3CODE, workingCopy } from './repositories.ts';
import type { Repository } from './repositories.ts';

export interface Given {
  old: Build;
  candidate: Build;
  cache: string;
  folder: string;
  allowed: Allowed[];
  say: (line: string) => void;
}

export interface Section extends Judged {
  title: string;
}

const FULL = ['check', '--full', '--base', 'HEAD', '--json'];
const CHANGE = ['check', '--base', 'HEAD', '--json'];
// Lawcheck ends the script rules of a run after 10 minutes itself, so a run past this one hangs.
const FULL_LIMIT_MS = 720_000;
const CHANGE_LIMIT_MS = 60_000;
const FULL_RUNS = 2;
const CHANGE_RUNS = 5;

interface Check {
  build: Build;
  dir: string;
  args: string[];
  limitMs: number;
}

async function check({ build, dir, args, limitMs }: Check, say: Given['say']): Promise<Measured> {
  const run = await measure({ argv: [...build.start, ...args], cwd: dir, limitMs });
  const { error, lines } = answerOf(run);
  say(`  ${build.name}: ${(run.cpuMs / 1000).toFixed(1)} s of processor, ${(run.wallMs / 1000).toFixed(1)} s, ${megabytes(run.together)}, ${error ?? `${lines.length} lines`}`);
  return run;
}

interface Turns {
  args: string[];
  limitMs: number;
  runs: number;
  // Whether each run starts with nothing kept from the runs before it.
  fresh: boolean;
}

const dirOf = ({ folder }: Given, id: string, build: Build) => join(folder, id, build.name);

async function inTurns(given: Given, id: string, { args, limitMs, runs, fresh }: Turns): Promise<{ old: Measured[]; candidate: Measured[] }> {
  const sides = { old: [] as Measured[], candidate: [] as Measured[] };
  for (let round = 0; round < runs; round++) {
    for (const side of ['old', 'candidate'] as const) {
      const build = given[side];
      const dir = dirOf(given, id, build);
      if (fresh) forget(dir);
      sides[side].push(await check({ build, dir, args, limitMs }, given.say));
    }
  }
  return sides;
}

const allowedIn = ({ allowed }: Given, { id }: Repository) => allowed.filter(({ repository }) => repository === id);

export async function light(given: Given): Promise<Section[]> {
  for (const build of [given.old, given.candidate]) workingCopy({ repository: T3CODE, law: 't3code-light', cache: given.cache, dir: dirOf(given, T3CODE.id, build) });
  const sides = await inTurns(given, T3CODE.id, { args: FULL, limitMs: FULL_LIMIT_MS, runs: FULL_RUNS, fresh: true });
  return [{ title: 't3code, light law, every file', ...besideEachOther(sides, allowedIn(given, T3CODE)) }];
}

const PAIR = [
  { repository: GUAVA, law: 'guava', edit: 'guava/src/com/google/common/base/Strings.java' },
  { repository: NEWTONSOFT, law: 'newtonsoft', edit: 'Src/Newtonsoft.Json/JsonConvert.cs' },
];

export async function pair(given: Given): Promise<Section[]> {
  const sections: Section[] = [];
  for (const { repository, law, edit } of PAIR) {
    const { id } = repository;
    const allowed = allowedIn(given, repository);
    const dirs = [given.old, given.candidate].map((build) => dirOf(given, id, build));
    for (const dir of dirs) workingCopy({ repository, law, cache: given.cache, dir });
    const full = await inTurns(given, id, { args: FULL, limitMs: FULL_LIMIT_MS, runs: FULL_RUNS, fresh: true });
    for (const dir of dirs) appendFileSync(join(dir, edit), '\n// one more line\n');
    // The full check before it left what Lawcheck keeps between runs, as on the computer of a person who works there.
    const change = await inTurns(given, id, { args: CHANGE, limitMs: CHANGE_LIMIT_MS, runs: CHANGE_RUNS, fresh: false });
    sections.push({ title: `${id}, every file`, ...besideEachOther(full, allowed) }, { title: `${id}, one changed file`, ...besideEachOther(change, allowed) });
  }
  return sections;
}

// A file over 512 KiB, and a use its type may not make.
export const PLANTED = { file: 'apps/server/src/orchestration-v2/Orchestrator.ts', line: 'import "../../../web/src/main.tsx";', code: 'forbidden-use', target: 'apps/web/src/main.tsx' };
const LARGE_OUTPUT_BYTES = 8 * 1024 * 1024;

function plant(dir: string): number {
  const path = join(dir, PLANTED.file);
  appendFileSync(path, `${PLANTED.line}\n`);
  return readFileSync(path, 'utf8').split('\n').length - 1;
}

const oneSided = (runs: Measured[]): Row[] => costs({ old: runs, candidate: runs }).map((row) => ({ ...row, old: '', times: null, verdict: '' }));

export function findsPlanted(what: string, runs: Measured[], line: number): string[] {
  const at = `${PLANTED.file}:${line}  error[${PLANTED.code}]`;
  return runs.flatMap((run, index) => {
    const { error, lines } = answerOf(run);
    if (error !== null || lines.some((found) => found.startsWith(at) && found.includes(PLANTED.target))) return [];
    return [`${what}, run ${index + 1}: the break planted at ${PLANTED.file}:${line}, a file over 512 KiB, is not found`];
  });
}

export function largeOutput(runs: Measured[]): string[] {
  return runs.flatMap((run, index) => {
    const bytes = Buffer.byteLength(run.stdout);
    if (answerOf(run).error !== null || bytes > LARGE_OUTPUT_BYTES) return [];
    return [`every file, run ${index + 1}: the output holds ${megabytes(bytes)}, and the check needs more than ${megabytes(LARGE_OUTPUT_BYTES)} to try the pipe`];
  });
}

export async function heavy(given: Given): Promise<Section[]> {
  const { candidate: build, cache, say } = given;
  const dir = dirOf(given, T3CODE.id, build);
  workingCopy({ repository: T3CODE, law: 't3code-heavy', cache, dir });
  const line = plant(dir);
  const change: Measured[] = [];
  const full: Measured[] = [];
  // The changed file alone needs little memory, so it says whether the break is found also when the check of every file ends without an answer.
  for (let round = 0; round < FULL_RUNS; round++) change.push(await check({ build, dir, args: CHANGE, limitMs: CHANGE_LIMIT_MS }, say));
  for (let round = 0; round < FULL_RUNS; round++) {
    forget(dir);
    full.push(await check({ build, dir, args: FULL, limitMs: FULL_LIMIT_MS }, say));
  }
  return [
    { title: 't3code, heavy law, one changed file over 512 KiB', rows: oneSided(change), notes: [], problems: [...sameEachTime('one changed file', change), ...findsPlanted('one changed file', change, line)] },
    { title: 't3code, heavy law, every file', rows: oneSided(full), notes: [], problems: [...sameEachTime('every file', full), ...largeOutput(full), ...findsPlanted('every file', full, line)] },
  ];
}
