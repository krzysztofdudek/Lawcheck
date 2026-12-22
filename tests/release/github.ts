import { execFileSync } from 'node:child_process';

// The pages GitHub answers with for a path of this repository.
export type Api = (path: string) => unknown[];

export const github: Api = (path) =>
  JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', `repos/${process.env.GITHUB_REPOSITORY}/${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 })) as unknown[];

export interface Job {
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
  runner_name: string | null;
  run_attempt: number;
}

// The jobs of the last attempt of a run. GitHub lists every job in each attempt, those that did not run again as copies, so a job the last attempt lacks was never made there, and its result in an earlier attempt may be about another package.
export function jobsOf(api: Api, run: string): Map<string, Job> {
  const jobs = api(`actions/runs/${run}/jobs?filter=all&per_page=100`).flatMap((page) => (page as { jobs: Job[] }).jobs);
  const last = Math.max(0, ...jobs.map((job) => job.run_attempt));
  return new Map(jobs.filter((job) => job.run_attempt === last).map((job) => [job.name, job]));
}

export interface Run {
  id: number;
  event: string;
  status: string;
  conclusion: string | null;
  display_title: string;
  html_url: string;
}

// The runs of one workflow on one commit, the newest first.
export const runsOf = (api: Api, workflow: string, commit: string): Run[] =>
  api(`actions/workflows/${workflow}/runs?head_sha=${commit}&per_page=100`).flatMap((page) => (page as { workflow_runs: Run[] }).workflow_runs).sort((a, b) => b.id - a.id);
