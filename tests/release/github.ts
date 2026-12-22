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

// filter=all, because a part that was not run again stands only in its own attempt; the last attempt of each job is the one that counts.
export function jobsOf(api: Api, run: string): Map<string, Job> {
  const last = new Map<string, Job>();
  for (const job of api(`actions/runs/${run}/jobs?filter=all&per_page=100`).flatMap((page) => (page as { jobs: Job[] }).jobs)) {
    if (job.run_attempt >= (last.get(job.name)?.run_attempt ?? 0)) last.set(job.name, job);
  }
  return last;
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
