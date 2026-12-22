import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { github, jobsOf, runsOf, type Api, type Run } from './github.ts';
import { version } from './parts.ts';
import { onNpm } from './papers.ts';

// The name of a whole run of release-gate.yml, and of the job that judges it.
export const WHOLE = 'Release gate';
export const JUDGE = 'release gate';

// An alpha goes under latest too (the job publish), a prerelease X.Y.Z-<id>.N under <id> when it starts with a letter, and any other prerelease under next, because npm refuses a dist-tag that reads as a version.
export function disttag(wanted: string): string {
  const pre = /^[^-]+-([^.]+)/.exec(wanted)?.[1];
  if (pre === undefined) return 'latest';
  return /^[A-Za-z][A-Za-z0-9-]*$/.test(pre) ? pre : 'next';
}

// Why a tag may not be released at a commit, whatever the gate said. A re-run keeps the commit of the first run, so a tag moved since names another one.
export function tagProblem(api: Api, tag: string, commit: string, wanted: string): string | null {
  if (tag !== `v${wanted}`) return `the tag ${tag} is not v${wanted}, the version of package.json`;
  const [named] = api(`commits/refs/tags/${tag}`) as { sha: string }[];
  return named?.sha === commit ? null : `the tag ${tag} now names ${named?.sha}, and this run is for ${commit}; the push of the tag there starts its own run`;
}

const isWhole = (run: Run): boolean => run.event === 'workflow_dispatch' && run.display_title === WHOLE;

function refusal(api: Api, run: Run): string | null {
  if (!isWhole(run)) return 'not a whole run of the gate';
  if (run.status !== 'completed') return 'it is still going, and the release waits for it';
  const judge = jobsOf(api, String(run.id)).get(JUDGE);
  if (judge?.conclusion !== 'success') return `its job ${JUDGE} is ${judge?.conclusion ?? judge?.status ?? 'missing'}, and the run ended as ${run.conclusion}`;
  const kept = api(`actions/runs/${run.id}/artifacts?per_page=100`).flatMap((page) => (page as { artifacts: { name: string; expired: boolean }[] }).artifacts).filter((artifact) => !artifact.expired).map((artifact) => artifact.name);
  // The job leaves release-gate only when its run counts for a release, so a rehearsal has none.
  const gone = ['release-gate', 'package'].filter((name) => !kept.includes(name));
  return gone.length === 0 ? null : `it kept no ${gone.join(' and no ')}: it was a rehearsal, or it is older than 30 days`;
}

// The run of the gate whose package is released, or why each run on the commit does not count. The newest whole run decides alone: an older green one would hide what a newer one found with its new seeds.
export function gateRun(api: Api, commit: string): { run: number | null; refused: string[] } {
  const refused: string[] = [];
  for (const run of runsOf(api, 'release-gate.yml', commit)) {
    const why = refusal(api, run);
    if (why === null) return { run: run.id, refused };
    refused.push(`${run.html_url}: ${why}`);
    if (isWhole(run)) break;
  }
  return { run: null, refused };
}

// Whether the package in folder/package is the one the gate judged on this commit.
export function packageProblem(folder: string, commit: string, wanted: string): string | null {
  const gate = JSON.parse(readFileSync(join(folder, 'release-gate', 'gate.json'), 'utf8')) as { version: string; commit: string; sha256: string };
  if (gate.commit !== commit || gate.version !== wanted) return `the gate judged ${gate.version} at ${gate.commit}, not ${wanted} at ${commit}`;
  const found = createHash('sha256').update(readFileSync(join(folder, 'package', `lawcheck-${wanted}.tgz`))).digest('hex');
  process.stdout.write(`sha256 ${found}  lawcheck-${wanted}.tgz\n`);
  return found === gate.sha256 ? null : `the package has the sha256 ${found}, and the gate judged ${gate.sha256}`;
}

function refuse(message: string): never {
  process.stdout.write(`::error::${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const { LAWCHECK_TAG: tag = '', GITHUB_SHA: commit = '', GITHUB_OUTPUT: output } = process.env;
  const wanted = version();
  if (process.argv[2] === 'package') {
    const problem = packageProblem('.', commit, wanted);
    return problem === null ? undefined : refuse(problem);
  }
  const problem = tagProblem(github, tag, commit, wanted);
  if (problem !== null) refuse(problem);
  const published = await onNpm(wanted);
  const { run, refused } = published ? { run: null, refused: [] } : gateRun(github, commit);
  if (published) process.stdout.write(`::notice::${wanted} is on npm already, so nothing is published\n`);
  for (const line of refused) process.stdout.write(`${line}\n`);
  if (!published && run === null) refuse(`${commit} is not released. ${refused.at(-1) ?? 'It has no release gate'}. The newest whole gate on the commit decides: once it is green, run this run again (gh workflow run release-gate.yml --ref <the branch at that commit> starts one)`);
  if (output !== undefined) appendFileSync(output, `version=${wanted}\ndisttag=${disttag(wanted)}\npublished=${published}\nrun=${run ?? ''}\n`);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
