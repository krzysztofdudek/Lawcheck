import type { Launcher } from './hook-texts.js';

export const LAWS = ['own', 'base', 'both'] as const;
export type Law = (typeof LAWS)[number];

export const SERVICES = ['github', 'gitlab', 'azure'] as const;
export type Service = (typeof SERVICES)[number];

export interface Job {
  law: Law;
  launcher: Launcher;
  // The branch that pushes are checked on.
  branch: string;
  // The folder of the law below the top, and the folder of the package.json that names lawcheck.
  prefix: string;
  install: string[];
  // Whether the install runs in the folder of the law, where its package.json is.
  installInLaw: boolean;
}

const LAW_OF_BASE = 'if git cat-file -e "$base:./.lawcheck/law.yaml" 2> /dev/null; then';

export function checkLines({ law, launcher: { command } }: Job): string[] {
  const own = `${command} check --base "$base"`;
  const base = `${command} check --base "$base" --law-from "$base"`;
  if (law === 'own') return [own];
  if (law === 'base') return [LAW_OF_BASE, `  ${base}`, 'else', `  ${own}`, 'fi'];
  return [own, LAW_OF_BASE, '  echo "Checking again with the law of $base"', `  ${base}`, 'fi'];
}

function yamlWord(text: string): string {
  return /^[\w./ -]+$/.test(text) && !/^[ -]|[ ]$/.test(text) ? text : JSON.stringify(text);
}

export function githubWorkflow(job: Job): string {
  const { launcher, branch, prefix, install } = job;
  const lines = [
    'name: lawcheck',
    'on:',
    '  pull_request:',
    '  merge_group:',
    '  push:',
    `    branches: [${yamlWord(branch)}]`,
    'permissions:',
    '  contents: read',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '        with:',
    '          fetch-depth: 0',
    '          persist-credentials: false',
    '      - uses: actions/setup-node@v4',
    '        with:',
    '          node-version: 24',
    ...install.flatMap((line) => [`      - run: ${line}`, ...(job.installInLaw ? [`        working-directory: ${yamlWord(prefix)}`] : [])]),
    '      - name: Check the change',
    ...(prefix === '' ? [] : [`        working-directory: ${yamlWord(prefix)}`]),
    '        env:',
    '          EVENT: ${{ github.event_name }}',
    '          BASE_REF: ${{ github.base_ref }}',
    '          MERGE_BASE: ${{ github.event.merge_group.base_sha }}',
    '          BEFORE: ${{ github.event.before }}',
    '        run: |',
    '          set -e',
    '          case "$EVENT" in',
    '            pull_request) base="origin/$BASE_REF" ;;',
    '            merge_group) base="$MERGE_BASE" ;;',
    '            *)',
    '              base="$BEFORE"',
    '              git rev-parse --verify --quiet "$base^{commit}" > /dev/null || base=$(git rev-parse --verify --quiet HEAD^ || true) ;;',
    '          esac',
    '          if [ -z "$base" ]; then',
    `            ${launcher.command} check --full`,
    '            exit',
    '          fi',
    ...checkLines(job).map((line) => `          ${line}`),
    '',
  ];
  return lines.join('\n');
}

function installed({ prefix, install, installInLaw }: Job): string[] {
  const enter = prefix === '' ? [] : [`cd ${JSON.stringify(prefix)}`];
  return installInLaw ? [...enter, ...install] : [...install, ...enter];
}

export const GITLAB_BASE = 'origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME';
export const AZURE_BASE = 'origin/${SYSTEM_PULLREQUEST_TARGETBRANCH#refs/heads/}';

// A service that sets the target branch gives Lawcheck the base of the change by itself; --law-from has no default.
export function scriptOf({ law, launcher: { command } }: Job, base: string): string[] {
  const own = `${command} check`;
  const fromBase = `${command} check --law-from "$base"`;
  if (law === 'own') return [own];
  const other = law === 'base' ? [LAW_OF_BASE, `  ${fromBase}`, 'else', `  ${own}`, 'fi'] : [own, LAW_OF_BASE, `  ${fromBase}`, 'fi'];
  return [`base="${base}"`, ...other];
}

export function gitlabJob(job: Job): string[] {
  const fetch = `git fetch origin "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/remotes/${GITLAB_BASE}"`;
  return [
    'lawcheck:',
    '  image: node:24',
    '  variables:',
    '    GIT_DEPTH: 0',
    '  rules:',
    '    - if: $CI_PIPELINE_SOURCE == "merge_request_event"',
    '  script:',
    ...[fetch, ...installed(job)].map((line) => `    - ${line}`),
    '    - |',
    '      set -e',
    ...scriptOf(job, GITLAB_BASE).map((line) => `      ${line}`),
  ];
}

// Azure Repos starts a pipeline for a pull request only through a branch policy, and its script step goes on after a line that fails.
export function azureJob(job: Job): string[] {
  return [
    '# Azure Repos: add this pipeline as a build validation policy of the target branch.',
    'pool:',
    '  vmImage: ubuntu-latest',
    'steps:',
    '  - checkout: self',
    '    fetchDepth: 0',
    '  - task: UseNode@1',
    '    inputs:',
    "      version: '24.x'",
    '  - script: |',
    '      set -e',
    ...[...installed(job), ...scriptOf(job, AZURE_BASE)].map((line) => `      ${line}`),
  ];
}
