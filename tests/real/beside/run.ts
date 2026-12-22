import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { allowedFrom } from './allowed.ts';
import { installed, introduced, samePackage } from './builds.ts';
import { heavy, light, pair } from './parts.ts';
import type { Given, Section } from './parts.ts';
import { CannotRun } from './repositories.ts';
import { report } from './table.ts';

const USAGE = `usage: node tests/real/beside/run.ts --candidate <package file or version> [--old <package file or version>] [--part light|heavy|pair]... [--cache <folder>]
  --old    the version to stand beside, latest on npm when left out
  --part   one part alone, or several; every part when left out
  --cache  where the pinned repositories are kept for the next run; a temporary folder when left out`;

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PARTS: Record<string, (given: Given) => Promise<Section[]>> = { light, heavy, pair };

function asked(): { candidate: string; old: string; parts: string[]; cache: string | undefined } {
  const { values } = parseArgs({ options: { candidate: { type: 'string' }, old: { type: 'string' }, part: { type: 'string', multiple: true }, cache: { type: 'string' } } });
  const parts = values.part ?? Object.keys(PARTS);
  if (values.candidate === undefined) throw new Error('names no candidate');
  const unknown = parts.find((part) => !Object.hasOwn(PARTS, part));
  if (unknown !== undefined) throw new Error(`knows no part ${unknown}`);
  return { candidate: values.candidate, old: values.old ?? 'latest', parts, cache: values.cache };
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

async function main(folder: string): Promise<number> {
  const { candidate, old, parts, cache } = asked();
  const kept = cache === undefined ? join(folder, 'cache') : resolve(cache);
  mkdirSync(kept, { recursive: true });
  const [released, tried] = [installed(old, 'old', join(folder, 'builds', 'old')), installed(candidate, 'candidate', join(folder, 'builds', 'candidate'))];
  say(introduced(released, tried));
  const allowed = allowedFrom(readFileSync(new URL('./allowed-differences.json', import.meta.url), 'utf8'), readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), released.version);
  const given = { old: released, candidate: tried, cache: kept, folder, allowed, say };
  const sections: Section[] = [];
  for (const part of parts) {
    const began = Date.now();
    say(`${part}:`);
    sections.push(...(await PARTS[part]!(given)));
    say(`  the part took ${Math.round((Date.now() - began) / 1000)} s`);
  }
  say(`\n${report(sections, samePackage(released, tried))}`);
  return sections.some(({ problems }) => problems.length > 0) ? 1 : 0;
}

const folder = mkdtempSync(join(tmpdir(), 'lawcheck-beside-'));
try {
  process.exitCode = await main(folder);
} catch (error) {
  // Exit 2 says that the check could not run, which tells nothing of the candidate.
  process.exitCode = 2;
  say(error instanceof CannotRun ? `COULD NOT RUN  ${error.message}` : `${(error as Error).message}\n${USAGE}`);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
