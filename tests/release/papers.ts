import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../harness/sets.ts';
import { version } from './parts.ts';
import { stale } from './results.ts';
import type { StartTool } from './start.ts';

const MANIFESTS = ['package-lock.json', 'plugin/.claude-plugin/plugin.json', 'plugin/.codex-plugin/plugin.json', 'plugin/.plugin/plugin.json', 'plugin/.antigravity-plugin/plugin.json'];

// What the lead runs before the gate, as tests/release/results.json names it: { "<point>": { "version": "0.2.0", "result": "green" } }.
export const POINTS = { projects: "the owner's projects", reviewers: 'the real reviewers', setup: 'the setup helper', texts: 'the texts' };

// The section of CHANGELOG.md for a version, with no blank line around it.
export function notesOf(changelog: string, wanted: string): string {
  const lines = changelog.split('\n');
  const from = lines.findIndex((line) => line.startsWith(`## [${wanted}]`));
  if (from === -1) return '';
  const length = lines.slice(from + 1).findIndex((line) => line.startsWith('## ['));
  return lines.slice(from + 1, length === -1 ? undefined : from + 1 + length).join('\n').trim();
}

function pointProblems(root: string, wanted: string): string[] {
  const path = join(root, 'tests', 'release', 'results.json');
  const results = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, { version?: string; result?: string }>) : {};
  return Object.entries(POINTS).flatMap(([point, what]) => {
    const found = results[point];
    if (found === undefined) return [`${what}: tests/release/results.json has no ${point}`];
    if (found.version !== wanted) return [`${what}: the result in tests/release/results.json is of ${found.version}, not of ${wanted}`];
    return found.result === 'green' ? [] : [`${what}: the result in tests/release/results.json is ${found.result}, not green`];
  });
}

// What a commit lacks to be released as the version it names.
export function paperProblems(root: string, wanted: string): string[] {
  const json = (path: string): any => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const problems = MANIFESTS.filter((path) => json(path).version !== wanted).map((path) => `${path} says ${json(path).version}, not ${wanted}`);
  // The agents install the plugin of the tag that the marketplace names, so a release that names another one would never reach them.
  const ref = json('.claude-plugin/marketplace.json').plugins.find((plugin: { name: string }) => plugin.name === 'lawcheck')?.source?.ref;
  if (ref !== `v${wanted}`) problems.push(`.claude-plugin/marketplace.json names the plugin of ${ref ?? 'no tag'}, not of v${wanted}`);
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  if (notesOf(changelog, wanted) === '') problems.push(`CHANGELOG.md has no section for ${wanted}`);
  // Test 152 asks for the marketplace text of this release only when nothing is left there.
  if (notesOf(changelog, 'Unreleased') !== '') problems.push('CHANGELOG.md still has text under Unreleased');
  return [...problems, ...pointProblems(root, wanted)];
}

// What each point checked and no longer holds. Only the part papers asks: it has the build, and the last job of the gate has none.
export async function staleProblems(root: string, start?: StartTool): Promise<string[]> {
  return Object.entries(await stale(root, start)).flatMap(([point, found]) => found.map((why) => `${POINTS[point as keyof typeof POINTS]}: ${why}`));
}

export async function onNpm(wanted: string): Promise<boolean> {
  const answer = await fetch(`https://registry.npmjs.org/lawcheck/${wanted}`);
  if (answer.status !== 200 && answer.status !== 404) throw new Error(`npm answered ${answer.status} when asked for lawcheck ${wanted}`);
  return answer.status === 200;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wanted = version();
  const rehearsal = await onNpm(wanted);
  const problems = [...paperProblems(ROOT, wanted), ...(await staleProblems(ROOT))];
  for (const problem of problems) process.stdout.write(`::${rehearsal ? 'notice' : 'error'}::${problem}\n`);
  process.stdout.write(rehearsal ? `${wanted} is on npm, so this run is a rehearsal and counts for no release\n` : `${wanted} is not on npm, so this run is for its release\n`);
  if (problems.length > 0 && !rehearsal) process.exit(1);
}
