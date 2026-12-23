import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { allowedFrom } from '../real/beside/allowed.ts';
import type { Build } from '../real/beside/builds.ts';
import { answerOf, sameFindings, type Allowed } from '../real/beside/judge.ts';
import type { Measured } from '../real/beside/measure.ts';
import { started, type Env, type StartTool } from './start.ts';

// Lawcheck ends the script rules of a run after 10 minutes itself, so a run past this one hangs.
const FULL_LIMIT_MS = 720_000;
const CHECK = ['check', '--full', '--base', 'HEAD', '--json'];
// Variables that would choose another base, law or reviewer than the repository's own.
const DROPPED = /^(LAWCHECK_|GITHUB_|CI$|CI_)/;

export interface Asked {
  // The root of the checkout whose build is the candidate.
  root: string;
  repositories: string[];
  // Puts the released build into the folder.
  released: (folder: string) => Build;
  // A file in the form of real/beside/allowed-differences.json, whose repository is the name of the repository's folder.
  allowed: string | undefined;
  env: Env;
  start: StartTool;
  say: (line: string) => void;
}

export interface Compared {
  result: 'green' | 'red';
  repositories: number;
  differing: number;
  findings: number;
}

type Runner = Pick<Asked, 'env' | 'start'>;

async function checked(build: Build, dir: string, { env, start }: Runner): Promise<Measured> {
  const own = Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.test(name)));
  const done = await start(build.start.at(-1)!, { args: CHECK, cwd: dir, env: own, limitMs: FULL_LIMIT_MS });
  return { code: done.code, late: done.code === null, stdout: done.stdout, stderr: done.stderr, wallMs: 0, cpuMs: 0, peaks: {}, together: 0, starts: {} };
}

// A clone for each build, so neither meets what the other kept, and the repository itself is never written to.
async function cloned(repository: string, dir: string, env: Env): Promise<string> {
  const done = await started({ program: 'git', args: ['clone', '-q', '--no-hardlinks', resolve(repository), dir], cwd: tmpdir(), env });
  if (done.code !== 0) throw new Error(`${repository} cannot be cloned: ${done.stderr.trim()}`);
  return dir;
}

interface Pair {
  old: Build;
  candidate: Build;
  runner: Runner;
}

async function compare({ old, candidate, runner }: Pair, repository: string, folder: string, allowed: Allowed[]): Promise<{ problems: string[]; findings: number }> {
  const sides: Measured[] = [];
  for (const build of [old, candidate]) sides.push(await checked(build, await cloned(repository, join(folder, build.name), runner.env), runner));
  const [before, after] = sides.map(answerOf);
  const errors = [before!, after!].flatMap(({ error }, at) => (error === null ? [] : [`the ${at === 0 ? 'old version' : 'candidate'}: ${error}`]));
  if (errors.length > 0) return { problems: errors, findings: 0 };
  const judged = sameFindings({ old: [sides[0]!], candidate: [sides[1]!] }, allowed);
  // A repository that keeps its law has no finding, and then only a new one says anything.
  const problems = judged.problems.filter((problem) => !problem.startsWith('the old version finds nothing'));
  return { problems, findings: before!.findings };
}

// The released version and the candidate on each repository. The names and the findings are printed, never kept.
export async function compareProjects({ root, repositories, released: install, allowed, env, start, say }: Asked): Promise<Compared> {
  const folder = mkdtempSync(join(tmpdir(), 'lawcheck-projects-'));
  try {
    const released = install(join(folder, 'builds'));
    const candidate: Build = { name: 'candidate', version: '', content: '', start: [process.execPath, join(root, 'dist', 'bin.cjs')] };
    const listed = allowed === undefined ? [] : allowedFrom(readFileSync(allowed, 'utf8'), readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), released.version);
    let differing = 0;
    let findings = 0;
    for (const [at, repository] of repositories.entries()) {
      const mine = listed.filter((entry) => entry.repository === basename(resolve(repository)));
      const done = await compare({ old: released, candidate, runner: { env, start } }, repository, join(folder, String(at)), mine);
      findings += done.findings;
      if (done.problems.length > 0) differing++;
      say(`${repository}: ${done.problems.length === 0 ? 'the same result' : done.problems.join('\n  ')}`);
    }
    return { result: differing === 0 ? 'green' : 'red', repositories: repositories.length, differing, findings };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
