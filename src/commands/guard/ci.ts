import { join } from 'node:path';
import { usage, Stop, errorItem } from '../../core/report/errors.js';
import { thenRun } from '../../core/report/next-steps.js';
import { named } from '../../core/text/escapes.js';
import type { Said } from '../../output/guard.js';
import { ciState, typed, WORKFLOWS } from '../../steps/opening/guards.js';
import type { Repository } from '../../steps/opening/guards.js';
import type { CommandContext } from '../../steps/running/command.js';
import { standsInTheWay, requireFolder, writeNewFile } from './hooks.js';
import { hookBase, installLines, launcherOf } from './repository.js';
import { azureJob, githubWorkflow, gitlabJob } from '../../core/settings/job-texts.js';
import type { Job, Law, Service } from '../../core/settings/job-texts.js';

const WHY_LAW = [
  '  own: the law as the pull request leaves it; misses one that loosens the law and breaks the old one',
  '  base: the law of the branch it goes into; misses one that breaks a rule it adds',
  '  both: catches both, and runs twice; a looser law is merged first, the code that needs it after',
];

export function lawNeeded(): Stop {
  const next = thenRun('ask the user which law judges a pull request', 'lawcheck guard ci --law both');
  return new Stop([{ ...errorItem('usage', 'lawcheck guard ci takes --law own, base or both: which law judges a pull request', { next }), lines: WHY_LAW }]);
}

const UNKNOWN = 'lawcheck guard ci cannot tell which service runs your jobs; pass --on github, gitlab or azure, or see lawcheck docs ci';

function hostService(address: string | null): Service | null {
  if (address === null) return null;
  if (/github\.com[:/]/.test(address)) return 'github';
  if (/gitlab/.test(address)) return 'gitlab';
  return /dev\.azure\.com|visualstudio\.com/.test(address) ? 'azure' : null;
}

function serviceOf({ tools: { git, disk } }: CommandContext, { top }: Repository): Service {
  if (disk.isThere(join(top, '.gitlab-ci.yml'))) return 'gitlab';
  if (disk.isThere(join(top, 'azure-pipelines.yml'))) return 'azure';
  if (disk.isFolder(join(top, '.github'))) return 'github';
  const found = hostService(git.remoteAddress(top, 'origin'));
  if (found === null) throw usage(UNKNOWN);
  return found;
}

function ciJob(context: CommandContext, repository: Repository, law: Law): Job {
  const launcher = launcherOf(context, repository);
  const version = context.version().match(/^\d+\.\d+\.\d+/)?.[0] ?? context.version();
  const { install, inLaw } = installLines(context, { repository, launcher, version });
  const base = hookBase(context, repository);
  const branch = base.startsWith('origin/') ? base.slice('origin/'.length) : (context.tools.git.currentBranch(repository.top) ?? 'main');
  return { law, launcher, branch, prefix: repository.prefix, install, installInLaw: inLaw };
}

const LAWS_SAID: Record<Law, string> = { own: 'its own law', base: 'the law of its base', both: 'its own law and by the law of its base' };

function writeWorkflow(context: CommandContext, repository: Repository, job: Job): Said {
  const { top } = repository;
  const file = `${WORKFLOWS}/lawcheck.yml`;
  requireFolder(context, top, '.github');
  requireFolder(context, top, WORKFLOWS);
  const text = githubWorkflow(job);
  if (!writeNewFile(context, { full: join(top, file), content: text, shown: file })) {
    const other = `${WORKFLOWS}/lawcheck-${(job.prefix || 'law').replace(/[^\w-]+/g, '-')}.yml`;
    const message = `${file} is there and does not run lawcheck check here, so Lawcheck wrote nothing`;
    throw standsInTheWay(message, `save this as ${named(other)}:`, text.trimEnd().split('\n'));
  }
  return { kind: 'job', laws: LAWS_SAID[job.law], file, typed: typed(repository, file), branch: job.branch };
}

export function guardCi(context: CommandContext, repository: Repository, law: Law, on: Service | null): Said {
  const state = ciState(context.tools.disk, repository);
  if (state.state === 'on') return { kind: 'already', place: 'ci', file: state.file };
  const service = on ?? serviceOf(context, repository);
  const job = ciJob(context, repository, law);
  if (service === 'github') return writeWorkflow(context, repository, job);
  return service === 'gitlab' ? { kind: 'shown', into: '.gitlab-ci.yml', lines: gitlabJob(job) } : { kind: 'shown', into: 'azure-pipelines.yml', lines: azureJob(job) };
}
