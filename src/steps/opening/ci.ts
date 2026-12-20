// Variables that CI services set for every job, beside CI itself, which some leave out.
export const CI_VARIABLES = ['GITHUB_ACTIONS', 'GITLAB_CI', 'TF_BUILD', 'JENKINS_URL', 'BUILDKITE', 'CIRCLECI', 'TRAVIS', 'BITBUCKET_BUILD_NUMBER', 'TEAMCITY_VERSION', 'APPVEYOR', 'DRONE', 'CODEBUILD_BUILD_ID', 'BUILD_ID', 'WOODPECKER'];

const CI_BASES = [
  { service: 'GITHUB_ACTIONS', variable: 'GITHUB_BASE_REF', branch: true },
  { service: 'GITLAB_CI', variable: 'CI_MERGE_REQUEST_TARGET_BRANCH_NAME', branch: true },
  { service: 'GITLAB_CI', variable: 'CI_COMMIT_BEFORE_SHA', branch: false },
  { service: 'TF_BUILD', variable: 'SYSTEM_PULLREQUEST_TARGETBRANCH', branch: true },
] as const;

export type CiBaseVariable = (typeof CI_BASES)[number]['variable'];

export type Environment = Record<string, string | undefined>;

function isOff(value: string | undefined): boolean {
  return ['', '0', 'false', 'no', 'off'].includes((value ?? '').trim().toLowerCase());
}

export function inCI(env: Environment): boolean {
  if (env.CI !== undefined) return !isOff(env.CI);
  return CI_VARIABLES.some((name) => !isOff(env[name]));
}

export function ciBase(env: Environment): { base: string; from: CiBaseVariable } | null {
  if (env.CI !== undefined && isOff(env.CI)) return null;
  for (const { service, variable, branch } of CI_BASES) {
    const value = (env[variable] ?? '').trim();
    if (isOff(env[service]) || value === '' || /^0+$/.test(value)) continue;
    return { base: branch ? `origin/${value.replace(/^refs\/heads\//, '')}` : value, from: variable };
  }
  return null;
}
