import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { inTemp, lawcheck, newRepository, ROOT } from './helpers.ts';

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

export async function judge(rule: string, probes: Record<string, Line[]>, others: Record<string, string> = {}, law?: (text: string) => string): Promise<void> {
  await inTemp(async (dir) => {
    const files = { ...lawFiles(), ...others };
    if (law !== undefined) files['.lawcheck/law.yaml'] = law(files['.lawcheck/law.yaml']!);
    for (const [path, lines] of Object.entries(probes)) files[path] = text(lines);
    const repo = newRepository(dir, files);
    for (const [path, lines] of Object.entries(probes)) assert.deepEqual(await tried(repo, rule, path), expected(lines), path);
  });
}
