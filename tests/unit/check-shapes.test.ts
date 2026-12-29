import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ciRead, lefthookRead, preCommitRead, readShell } from '../../dist/core/settings/guard-shapes.js';
import { hookScript, pastedLines, toolCommand, toolLines } from '../../dist/core/settings/hook-texts.js';
import { azureJob, githubWorkflow, gitlabJob, LAWS } from '../../dist/core/settings/job-texts.js';

type State = 'runs' | 'unknown' | 'none';
type Hook = 'pre-commit' | 'pre-push';

const at = (prefix: string, scripts: Record<string, string> = {}) => ({ prefix, scripts });
const CALL = 'lawcheck check --base origin/main';
const shell = (text: string, prefix = '', place: Hook | 'ci' = 'pre-commit') => readShell(text, at(prefix, { law: CALL, lint: 'eslint .' }), { place, folder: '', errexit: false }).state;

// What a plain sh makes of a hook, without -e unless the row says so.
const SHELL: [State, string, string][] = [
  ['runs', '', CALL],
  ['runs', '', `npm test\n${CALL}\n`],
  ['runs', '', `${CALL} || exit 1\nnpm test`],
  ['runs', '', `${CALL} || exit $?\nnpm test`],
  ['runs', '', `set -e\n${CALL}\nnpm test`],
  ['runs', '', `#!/bin/sh -e\n${CALL}\nnpm test`],
  ['runs', '', `. "$(dirname -- "$0")/_/husky.sh"\nnpx lint-staged\n${CALL}`],
  ['runs', '', `npx --no-install lawcheck check`],
  ['runs', '', `npx lawcheck check --base "origin/main" --strict`],
  ['runs', '', `pnpm exec lawcheck check`],
  ['runs', '', `yarn lawcheck check`],
  ['runs', '', `# a comment\n\n${CALL} # and one here`],
  ['none', '', ''],
  ['none', '', `# ${CALL}`],
  ['none', '', `npm test\n`],
  ['none', '', `npm run lint`],
  ...[
    `echo "${CALL}"`, `echo run ${CALL}`, `npm test # ${CALL}`, `git commit -m "${CALL}"`, `${CALL} || true`, `${CALL} || :\nnpm test`,
    `${CALL} || echo ignored`, `${CALL} || exit 0`, `lawcheck explain src`, `npm run law`, `sh -c '${CALL}'`, `cd app && ${CALL}`,
    `cd web && ${CALL}`, `${CALL}\nnpm test`, `set -e\nset +e\n${CALL}`, `set -e\nset +o errexit\n${CALL}\nnpm test`, `exec true\n${CALL}`,
    `trap 'exit 0' EXIT\n${CALL}`, `exit 0\n${CALL}`, `[ -n "$SKIP" ] && exit 0\n${CALL}`, `cat <<EOF\n${CALL}\nEOF`, `echo "\n${CALL}\n"`,
    `${CALL} | tee log`, `${CALL} &`, `! ${CALL}`, `if ${CALL}; then\n  echo ok\nfi`, `if [ -n "$CI" ]; then\n  ${CALL} || exit 1\nfi`,
    `for d in a b; do\n  ${CALL} || exit 1\ndone`, `check() {\n  ${CALL}\n}`, `test -d src && ${CALL}`, `npm test || ${CALL}`,
    `cd "$DIR"\n${CALL}`, `lawcheck check src/a.ts`, `lawcheck check --law ../other`, `docker run image ${CALL}`, `#!/usr/bin/env node\n${CALL}`,
    `echo a \\\n${CALL}`,
  ].map((text): [State, string, string] => ['unknown', '', text]),
  ['unknown', 'app', CALL],
  ['unknown', 'app', `cd application && ${CALL}`],
  ['unknown', 'app', `cd webapp\n${CALL}`],
];

test('test 2741: a hook file runs the check for a law only as a known shape or among plain lines, and another that names it is not known', () => {
  for (const [state, prefix, text] of SHELL) assert.equal(shell(text, prefix), state, `${prefix}: ${text}`);
  // The commit itself is a base only before a commit.
  assert.deepEqual((['pre-commit', 'pre-push', 'ci'] as const).map((place) => shell('lawcheck check --base HEAD', '', place)), ['runs', 'unknown', 'unknown']);
});

const judged = (prefix: string) => ({ launcher: { command: 'npx --no-install lawcheck', runner: 'npx' as const }, base: 'origin/main', prefix });

test('test 2741: what guard writes and prints for a hook is read as running the check, under its own folder only', () => {
  for (const hook of ['pre-commit', 'pre-push'] as const) {
    for (const prefix of ['', 'my app']) {
      const written = hookScript(hook, judged(prefix));
      const pasted = `npm test\n${pastedLines(hook, judged(prefix)).join('\n')}\nnpm test`;
      for (const text of [written, pasted]) {
        assert.equal(shell(text, prefix, hook), 'runs', text);
        assert.equal(shell(text, prefix === '' ? 'other' : 'my', hook), 'unknown', text);
        assert.equal(shell(`exit 0\n${text}`, prefix, hook), 'unknown', text);
      }
      const lefthook = toolLines('lefthook', hook, judged(prefix)).join('\n');
      assert.equal(lefthookRead(lefthook, hook, at(prefix)).state, 'runs', lefthook);
      const preCommit = ['repos:', ...toolLines('pre-commit', hook, judged(prefix))].join('\n');
      assert.equal(preCommitRead(preCommit, hook, at(prefix)).state, 'runs', preCommit);
      assert.equal(preCommitRead(`exclude: .*\n${preCommit}`, hook, at(prefix)).state, 'runs');
      assert.equal(preCommitRead(preCommit.replace('        always_run: true\n', '').replace(/\n {8}always_run: true$/, ''), hook, at(prefix)).state, 'unknown');
    }
  }
});

const job = (law: (typeof LAWS)[number]) => ({ law, launcher: judged('').launcher, branch: 'main', prefix: '', install: ['npm install'], installInLaw: false });
const workflow = (step: string, on = 'pull_request', more = ''): string => `name: ci\non: ${on}\n${more}jobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n${step}\n`;
const step = (more = ''): string => workflow(`      - run: ${CALL}\n${more}`);

test('test 2742: the job guard prints for each service and law is read as running the check', () => {
  for (const law of LAWS) {
    assert.equal(ciRead('github', githubWorkflow(job(law)), at('')).state, 'runs', law);
    assert.equal(ciRead('gitlab', gitlabJob(job(law)).join('\n'), at('')).state, 'runs', law);
    assert.equal(ciRead('azure', azureJob(job(law)).join('\n'), at('')).state, 'runs', law);
    assert.equal(ciRead('azure', azureJob(job(law)).join('\n').replace('      set -e\n', ''), at('')).state, law === 'own' ? 'runs' : 'unknown', law);
  }
});

type Ci = [State, 'github' | 'gitlab' | 'azure', string, string];

const CI: Ci[] = [
  ['runs', 'github', '', step()],
  ['runs', 'github', '', workflow(`      - run: ${CALL}\n      - run: npm test\n        working-directory: web`, '[push, pull_request]')],
  ['runs', 'github', 'app', step('        working-directory: app')],
  ['unknown', 'github', 'app', step('        working-directory: application')],
  ['unknown', 'github', '', workflow(`      - name: run ${CALL}\n        run: npm test`)],
  ...['        continue-on-error: true', '        continue-on-error: ${{ true }}', "        if: github.actor == 'me'", '        shell: bash {0}'].map((more): Ci => ['unknown', 'github', '', step(more)]),
  ...['workflow_dispatch', 'push', '{push: {tags: ["v*"]}}', '{pull_request: {paths: [src/**]}}'].map((on): Ci => ['unknown', 'github', '', workflow(`      - run: ${CALL}`, on)]),
  ['unknown', 'github', '', workflow(`      - run: ${CALL}`, 'pull_request', 'defaults:\n  run:\n    shell: bash {0}\n')],
  ['unknown', 'github', '', workflow(`      - run: lawcheck check --base HEAD`)],
  ['unknown', 'github', '', workflow(`      - run: ${CALL}`, '{pull_request: {branches: [release]}}')],
  ['unknown', 'github', '', step('    env:\n      LAWCHECK_BASE: HEAD')],
  ['runs', 'gitlab', '', `law:\n  script:\n    - ${CALL}\n    - npm test\n`],
  ...['allow_failure: true', 'when: manual', 'when: never', 'rules:\n    - when: never', 'only: [tags]'].map((more): Ci => ['unknown', 'gitlab', '', `law:\n  ${more}\n  script: ${CALL}\n`]),
  ['unknown', 'gitlab', '', `.law:\n  script: ${CALL}\n`],
  ['unknown', 'gitlab', '', `before_script: [set +e]\nlaw:\n  script: ${CALL}\n`],
  ['runs', 'azure', '', `steps:\n  - script: ${CALL}\n`],
  ['runs', 'azure', '', `steps:\n  - script: |\n      set -e\n      ${CALL}\n      npm test\n`],
  ['unknown', 'azure', '', `steps:\n  - script: |\n      ${CALL}\n      npm test\n`],
  ['unknown', 'azure', '', `steps:\n  - script: ${CALL}\n    continueOnError: true\n`],
  ['unknown', 'azure', '', `pr: none\nsteps:\n  - script: ${CALL}\n`],
  ['unknown', 'azure', '', `pr: [nope]\nsteps:\n  - script: ${CALL}\n`],
  ['unknown', 'azure', '', `steps: [\n  ${CALL}`],
  ['none', 'azure', '', `steps:\n  - script: npm test\n`],
];

test('test 2742: a job of GitHub, GitLab or Azure counts with the keys of the known job only', () => {
  for (const [state, kind, prefix, text] of CI) assert.equal(ciRead(kind, text, at(prefix)).state, state, `${kind} ${prefix}: ${text}`);
});

const local = (more: string, entry = CALL): string => `repos:\n  - repo: local\n    hooks:\n      - id: lawcheck\n        entry: ${entry}\n        language: system\n${more}`;
const WHOLE = '        pass_filenames: false\n        always_run: true\n';

test('test 2743: a hook of pre-commit counts for the stages it names, and one of lefthook for its own key', () => {
  const stages: [State, State, string][] = [
    ['runs', 'runs', WHOLE],
    ['unknown', 'runs', `${WHOLE}        stages: [pre-push]\n`],
    ['unknown', 'runs', `${WHOLE}        stages: [push]\n`],
    ['runs', 'unknown', `${WHOLE}        stages: [commit]\n`],
    ['unknown', 'unknown', `${WHOLE}        stages: [manual]\n`],
    ['unknown', 'unknown', ''],
    ['unknown', 'unknown', '        pass_filenames: false\n'],
    ['unknown', 'unknown', `${WHOLE}        files: ^src/\n`],
  ];
  for (const [commit, push, more] of stages) {
    assert.deepEqual((['pre-commit', 'pre-push'] as const).map((hook) => preCommitRead(local(more), hook, at('')).state), [commit, push], more);
  }
  const lefthook: [State, string, string][] = [
    ['runs', '', `pre-commit:\n  commands:\n    law:\n      run: ${CALL}\n`],
    ['runs', 'app', `pre-commit:\n  jobs:\n    - run: ${CALL}\n      root: app/\n`],
    ['unknown', '', `pre-push:\n  commands:\n    law:\n      run: ${CALL}\n`],
    ['unknown', '', `pre-commit:\n  commands:\n    law:\n      run: ${CALL} || true\n`],
    ['unknown', '', `pre-commit:\n  commands:\n    law:\n      run: ${CALL}\n      glob: "*.ts"\n`],
    ['unknown', '', `pre-commit:\n  skip: true\n  commands:\n    law:\n      run: ${CALL}\n`],
  ];
  for (const [state, prefix, text] of lefthook) assert.equal(lefthookRead(text, 'pre-commit', at(prefix)).state, state, text);
});

const page = (name: string): string => {
  const text = readFileSync(new URL('../../docs/ci.md', import.meta.url), 'utf8');
  return new RegExp(`<!-- example: ${name} -->\n\`\`\`\\w+\n([\\s\\S]*?)\`\`\``).exec(text)?.[1] ?? assert.fail(name);
};

test('test 2741: the hooks and the jobs as the CI page shows them are read as running the check', () => {
  assert.equal(shell(page('pre-commit-hook')), 'runs');
  assert.equal(shell(page('pre-push-hook'), '', 'pre-push'), 'runs');
  assert.equal(shell('lawcheck check --base main\n'), 'runs');
  assert.equal(shell('lawcheck check --base main || exit 1\n'), 'runs');
  const whole = page('ci-workflow');
  assert.equal(ciRead('github', whole, at('')).state, 'runs');
  const last = whole.trimEnd().split('\n').slice(0, -5);
  for (const law of ['ci-law-own', 'ci-law-base']) {
    const lines = page(law).trimEnd().split('\n').map((line) => `          ${line}`);
    assert.equal(ciRead('github', [...last, ...lines, ''].join('\n'), at('')).state, 'runs', law);
  }
});

test('test 2743: the one command printed for lefthook and pre-commit checks without the base branch, and keeps the failure of the check', () => {
  const repo = mkdtempSync(join(tmpdir(), 'lawcheck-snippet-'));
  const run = (hook: Hook, program: string) => {
    const command = toolCommand(hook, { launcher: { command: program, runner: 'global' }, base: 'no/such-base', prefix: '' });
    return spawnSync('sh', ['-c', command], { cwd: repo, encoding: 'utf8' });
  };
  try {
    spawnSync('git', ['init', '-q'], { cwd: repo });
    assert.equal(run('pre-commit', 'echo').stdout, 'check\n');
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'one'], { cwd: repo });
    assert.equal(run('pre-commit', 'echo').stdout, 'check --base HEAD\n');
    assert.equal(run('pre-push', 'echo').stdout, 'check\n');
    for (const hook of ['pre-commit', 'pre-push'] as const) assert.equal(run(hook, 'false').status, 1, hook);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
