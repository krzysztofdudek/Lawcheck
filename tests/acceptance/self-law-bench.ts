import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { git, GIT_ENV, inTemp, lawcheck, newRepository, ROOT } from './helpers.ts';

// In a message, LINE stands for the line of the code that starts with CHANGING.
export type Line = [code: string, ...messages: string[]];

export const CHANGING = 'const changing = ';

export function lawFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  const add = (folder: string) => {
    for (const entry of readdirSync(join(ROOT, folder), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) add(path);
      else if (path !== '.lawcheck/verdicts') files[path] = readFileSync(join(ROOT, path), 'utf8');
    }
  };
  add('.lawcheck');
  files['docs/codes.md'] = readFileSync(join(ROOT, 'docs', 'codes.md'), 'utf8');
  return files;
}

export function text(lines: Line[]): string {
  return lines.map(([code]) => code).join('\n') + '\n';
}

export function expected(lines: Line[]): string[] {
  const changing = lines.findIndex(([code]) => code.startsWith(CHANGING)) + 1;
  return lines.flatMap(([, ...messages], index) => messages.map((message) => `${index + 1} ${message.replace('LINE', String(changing))}`)).sort();
}

export async function tried(repo: string, rule: string, path: string): Promise<string[]> {
  const run = await lawcheck(repo, ['try', rule, path, '--json']);
  assert.equal(run.stderr, '');
  const document = JSON.parse(run.stdout) as { runs: { findings: { line: number | null; message: string }[] }[] };
  const findings = document.runs.flatMap((r) => r.findings.map((f) => `${f.line ?? ''} ${f.message}`)).sort();
  assert.equal(run.code, findings.length > 0 ? 1 : 0, run.stdout);
  return findings;
}

export type SourceType = { paths: string[]; types: Record<string, { paths: string[] }> };

// A path the type of the runner holds, taken from the law, so that a probe of the runner lies where the law puts it.
export function runnerProbe(): string {
  const law = parse(readFileSync(join(ROOT, '.lawcheck', 'law.yaml'), 'utf8')) as { types: { source: SourceType } };
  const [path] = law.types.source.types.runner!.paths;
  return `${path!.slice(0, -2)}probe.ts`;
}

const ADVISORY = new Set(['errors-name-the-fix', 'docs-state-facts']);
interface Finding {
  code: string;
  rule: string | null;
  severity: string;
  file: string;
  line?: number;
  message: string;
}

export interface Report {
  result: string;
  scope: { mode: string };
  findings: Finding[];
  waivers: { file: string; rule: string; reason: string }[];
  unresolved: { file: string; what: string; answer: string; reason: string | null }[];
}

export function seeRepository(): void {
  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: ROOT, env: GIT_ENV, stdio: 'ignore' });
  } catch {
    throw new Error('could not run: git cannot see the repository');
  }
}

export function cloneOfHead(dir: string): string {
  seeRepository();
  const repo = join(dir, 'clone');
  // --shared copies no object file: a checkout with thousands of loose objects spent most of the time of these tests on a loaded disk copying them.
  git(dir, 'clone', '-q', '--shared', ROOT, repo);
  return repo;
}

export async function blocking(repo: string): Promise<{ report: Report; found: string[] }> {
  const run = await lawcheck(repo, ['check', '--full', '--base', 'HEAD', '--json']);
  assert.equal(run.stderr, '');
  assert.equal(run.code, 0, run.stdout);
  const report = JSON.parse(run.stdout) as Report;
  assert.equal(report.result, 'pass');
  assert.equal(report.scope.mode, 'full');
  const found = report.findings
    .filter((f) => f.rule === null || !ADVISORY.has(f.rule))
    .map((f) => `${f.file}:${f.line ?? ''} ${f.severity}[${f.code}] ${f.message}`)
    .sort();
  return { report, found };
}

export async function judge(rule: string, probes: Record<string, Line[]>, others: Record<string, string> = {}, law?: (text: string) => string): Promise<void> {
  await inTemp(async (dir) => {
    const files = { ...lawFiles(), ...others };
    if (law !== undefined) files['.lawcheck/law.yaml'] = law(files['.lawcheck/law.yaml']!);
    for (const [path, lines] of Object.entries(probes)) files[path] = text(lines);
    const repo = newRepository(dir, files);
    for (const [path, lines] of Object.entries(probes)) assert.deepEqual(await tried(repo, rule, path), expected(lines), path);
  });
}
