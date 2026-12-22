import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { judge as judgeShards } from '../harness/merge.ts';
import { ROOT } from '../harness/sets.ts';
import { github, jobsOf, runsOf, type Api, type Job, type Run } from './github.ts';
import { chosenInputs, chosenParts, narrowed, SYSTEMS, version, type Part } from './parts.ts';
import { notesOf, onNpm, paperProblems } from './papers.ts';

// The commit status that the whole macOS set on the owner's Mac leaves (tests/release/macos-set.ts).
export const MARK = 'macOS set';
const LONG_MS = 12 * 60_000;

export interface Row { part: string; green: boolean; result: string; ms: number | null; note: string }

export interface Found {
  jobs: Map<string, Job>;
  mark: boolean;
  // The newest run of ci.yml on the commit that ran all of Linux.
  linux: Run | undefined;
  // Whether the shards of a system, judged as one run, are green; no entry when they were not all there to judge.
  merged: Partial<Record<string, boolean>>;
}

const took = (job: Job): number | null => (job.started_at === null || job.completed_at === null ? null : Date.parse(job.completed_at) - Date.parse(job.started_at));

// The mark stands in only where GitHub gave no machine: a part that ran on one in its last attempt and did not end green stays red.
const unmanned = (job: Job): boolean => job.conclusion !== 'success' && !job.runner_name;

function rowOf(name: string, os: string, { jobs, mark }: Found): Row {
  const job = jobs.get(name);
  if (job === undefined) return { part: name, green: false, result: 'missing', ms: null, note: 'this run has no such job' };
  if (os === 'macos-latest' && mark && unmanned(job)) return { part: name, green: true, result: 'green', ms: null, note: `GitHub had no machine; the mark "${MARK}" stands in` };
  const ms = took(job);
  const result = job.conclusion === 'success' ? 'green' : job.conclusion === 'failure' ? 'red' : (job.conclusion ?? job.status);
  return { part: name, green: result === 'green', result, ms, note: ms !== null && ms > LONG_MS ? 'longer than 12 minutes: split it' : '' };
}

function linuxRow(run: Run | undefined): Row {
  const part = 'Linux, the whole set on every Node';
  if (run === undefined) return { part, green: false, result: 'missing', ms: null, note: 'CI has no run of a push, or one started by hand, on this commit' };
  const green = run.status === 'completed' && run.conclusion === 'success';
  return { part, green, result: green ? 'green' : (run.conclusion ?? run.status), ms: null, note: `read from ${run.html_url}` };
}

export function rowsOf(expected: Part[], found: Found, whole: boolean): Row[] {
  const rows = [rowOf('package', 'ubuntu-latest', found), ...expected.map((part) => rowOf(part.name, part.os, found))];
  for (const [system, green] of Object.entries(found.merged)) rows.push({ part: `the shards of ${system} as one run`, green: green!, result: green ? 'green' : 'red', ms: null, note: '' });
  return whole ? [...rows, linuxRow(found.linux)] : rows;
}

export interface Verdict { green: boolean; counts: boolean; text: string }

const cell = (text: string): string => text.replaceAll('|', '\\|');
const minutes = (ms: number | null): string => (ms === null ? '' : `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')}`);

// papers is what the commit lacks for a release; a rehearsal only names it.
export function verdict(rows: Row[], whole: boolean, papers: string[], rehearsal: boolean): Verdict {
  const red = rows.filter((row) => !row.green).map((row) => row.part);
  if (whole && !rehearsal && papers.length > 0 && !red.includes('papers')) red.push('papers');
  const green = red.length === 0;
  const counts = green && whole && !rehearsal;
  const said = !whole ? 'A run of chosen parts counts for no release.' : rehearsal ? 'npm holds this version already, so this run is a rehearsal and counts for no release.' : counts ? 'This commit may be released.' : 'This commit may not be released.';
  const table = ['| Part | Result | Time | Note |', '|---|---|---|---|', ...rows.map((row) => `| ${row.part} | ${row.result} | ${minutes(row.ms)} | ${cell(row.note)} |`)];
  const lacks = whole && papers.length > 0 ? ['', rehearsal ? 'What a release still needs:' : 'What this release lacks:', '', ...papers.map((paper) => `- ${paper}`)] : [];
  return { green, counts, text: [`## ${green ? 'PASS' : `FAIL: ${red.join(', ')}`}`, '', said, '', ...table, ...lacks, ''].join('\n') };
}

// A pull request runs one Node alone, and its tests inside their own process, so only the other runs of CI count.
export const linuxRun = (api: Api, commit: string): Run | undefined => runsOf(api, 'ci.yml', commit).find((run) => run.event === 'push' || run.event === 'workflow_dispatch');

export const marked = (api: Api, commit: string): boolean =>
  api(`commits/${commit}/status`).flatMap((page) => (page as { statuses: { context: string; state: string }[] }).statuses).some((status) => status.context === MARK && status.state === 'success');

// The jobs and the Linux run, once they have ended: GitHub shows the end of a job a moment late, and CI may have started after the gate.
async function ended(api: Api, run: string, commit: string, { names, whole }: { names: string[]; whole: boolean }): Promise<Pick<Found, 'jobs' | 'linux'>> {
  for (let left = 40; ; left--) {
    const jobs = jobsOf(api, run);
    const linux = whole ? linuxRun(api, commit) : undefined;
    const open = names.some((name) => (jobs.get(name)?.status ?? 'completed') !== 'completed') || (linux !== undefined && linux.status !== 'completed');
    if (!open || left === 0) return { jobs, linux };
    await wait(30_000);
  }
}

async function mergedSystems(jobs: Map<string, Job>, expected: Part[]): Promise<Found['merged']> {
  const merged: Found['merged'] = {};
  mkdirSync('profiles', { recursive: true });
  for (const [os, system] of [['windows-latest', 'win32'], ['macos-latest', 'darwin']] as const) {
    const shards = expected.filter((part) => part.os === os && part.shard !== undefined);
    if (shards.length === 0 || shards.some((part) => jobs.get(part.name)?.conclusion !== 'success')) continue;
    const { text, failed } = await judgeShards(join('shards', system), system, { profile: join('profiles', `${system}.json`) });
    process.stdout.write(text);
    merged[SYSTEMS[os]] = !failed;
  }
  return merged;
}

// What release.yml takes from a run that counts: which package was judged at which commit, and the text of the GitHub release.
export function leave(folder: string, gate: { version: string; commit: string; sha256: string | undefined }, changelog: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'gate.json'), `${JSON.stringify(gate, null, 2)}\n`);
  writeFileSync(join(folder, 'notes.md'), `${notesOf(changelog, gate.version)}\n\n## Install\n\n\`\`\`\nnpm install --global lawcheck@${gate.version}\n\`\`\`\n`);
}

async function main(): Promise<void> {
  const { GITHUB_RUN_ID: run = '', GITHUB_SHA: commit = '', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, LAWCHECK_SHA256: sha256 } = process.env;
  const chosen = chosenInputs();
  const whole = !narrowed(chosen);
  const expected = chosenParts(chosen);
  const { jobs, linux } = await ended(github, run, commit, { names: expected.map((part) => part.name), whole });
  const found = { jobs, linux, mark: marked(github, commit), merged: await mergedSystems(jobs, expected) };
  const judged = verdict(rowsOf(expected, found, whole), whole, whole ? paperProblems(ROOT, version()) : [], await onNpm(version()));
  process.stdout.write(`\n${judged.text}`);
  if (summary !== undefined) appendFileSync(summary, judged.text);
  if (judged.counts) leave('release-gate', { version: version(), commit, sha256 }, readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'));
  if (output !== undefined) appendFileSync(output, `counts=${judged.counts}\n`);
  if (!judged.green) process.exitCode = 1;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
