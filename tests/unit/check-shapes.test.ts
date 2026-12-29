import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciRead, lefthookRead, preCommitRead } from '../../dist/core/settings/check-files.js';
import { readScript } from '../../dist/core/settings/shell-check.js';

type State = 'runs' | 'unknown' | 'none';

const at = (prefix: string, scripts: Record<string, string> = {}) => ({ prefix, scripts });
const CALL = 'lawcheck check --base origin/main';

// What a plain sh makes of a hook, without -e unless the row says so.
const SHELL: [State, string, string, string?][] = [
  ['runs', '', CALL],
  ['runs', '', `npm test\n${CALL}\n`],
  ['runs', '', `${CALL} || exit 1\nnpm test`],
  ['runs', '', `${CALL} || exit $?\nnpm test`],
  ['runs', '', `set -e\n${CALL}\nnpm test`],
  ['runs', '', `#!/bin/sh -e\n${CALL}\nnpm test`],
  ['runs', '', `npx --no-install lawcheck check`],
  ['runs', '', `pnpm exec lawcheck check`],
  ['runs', '', `./node_modules/.bin/lawcheck check`],
  ['runs', '', `sh -c '${CALL}'`],
  ['runs', '', `npm run law`],
  ['runs', '', `cd docs\ncd ..\n${CALL}`],
  ['runs', '', `(cd docs && npm test)\n${CALL}`],
  ['runs', '', `${CALL} && echo fine`],
  ['runs', '', `if git rev-parse -q --verify main; then\n  ${CALL} || exit 1\nelse\n  lawcheck check || exit 1\nfi`],
  ['runs', '', `if [ -f .lawcheck/law.yaml ]; then\n  ${CALL} || exit 1\nfi\nnpm test`],
  ['runs', '', `while read -r a b c d; do\n  case "$a" in refs/tags/*) continue ;; esac\n  ${CALL} || exit $?\ndone`],
  ['runs', 'app', `cd app && ${CALL}`],
  ['runs', 'app', `cd app || exit 1\n${CALL}`],
  ['runs', 'app', `(\n  top=$(git rev-parse --show-toplevel)\n  cd "$top"/app || exit 1\n  ${CALL} || exit 1\n) || exit 1\nnpm test`],
  ['runs', 'my app', `cd 'my app' && ${CALL}`],
  ['none', '', `echo "${CALL}"`],
  ['none', '', `echo run ${CALL}`],
  ['none', '', `# ${CALL}`],
  ['none', '', `npm test # ${CALL}`],
  ['none', '', `git commit -m "${CALL}"`],
  ['none', '', `${CALL} || true`],
  ['none', '', `${CALL} || :\nnpm test`],
  ['none', '', `${CALL} || echo ignored`],
  ['none', '', `lawcheck explain src`],
  ['none', '', `npm run lint`],
  ['none', 'app', CALL],
  ['none', 'app', `cd application && ${CALL}`],
  ['none', 'app', `cd webapp\n${CALL}`],
  ['none', '', `cd web && ${CALL}`],
  ['unknown', '', `${CALL}\nnpm test`],
  ['unknown', '', `set -e\nset +e\n${CALL}\nnpm test`],
  ['unknown', '', `${CALL} | tee log`],
  ['unknown', '', `${CALL} &`],
  ['unknown', '', `! ${CALL}`],
  ['unknown', '', `if ${CALL}; then\n  echo ok\nfi`],
  ['unknown', '', `if [ -n "$CI" ]; then\n  ${CALL} || exit 1\nfi`],
  ['unknown', '', `for d in a b; do\n  ${CALL} || exit 1\ndone`],
  ['unknown', '', `check() {\n  ${CALL}\n}`],
  ['unknown', '', `[ -n "$SKIP" ] && exit 0\n${CALL}`],
  ['unknown', '', `exit 0\n${CALL}`],
  ['unknown', '', `test -d src && ${CALL}`],
  ['unknown', '', `npm test || ${CALL}`],
  ['unknown', '', `cd "$DIR" && ${CALL}`],
  ['unknown', '', `lawcheck check src/a.ts`],
  ['unknown', '', `lawcheck check --law ../other`],
  ['unknown', '', `docker run image ${CALL}`],
  ['unknown', 'app', `cd app/src && ${CALL}`],
];

test('test 2741: a shell text runs the check for a law only when a line really runs it there and its failure counts, and a doubt is said as one', () => {
  for (const [state, prefix, text] of SHELL) assert.equal(readScript({ text, folder: '', errexit: false }, at(prefix, { law: CALL, lint: 'eslint .' })).state, state, `${prefix}: ${text}`);
});

const workflow = (step: string, on = 'pull_request'): string => `name: ci\non: ${on}\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n${step}\n`;

const CI: [State, 'github' | 'gitlab' | 'azure', string, string][] = [
  ['runs', 'github', '', workflow(`      - run: ${CALL}`)],
  ['runs', 'github', '', workflow(`      - run: ${CALL}\n      - run: npm test\n        working-directory: web`)],
  ['runs', 'github', 'app', workflow(`      - run: ${CALL}\n        working-directory: app`)],
  ['none', 'github', 'app', workflow(`      - run: ${CALL}\n        working-directory: application`)],
  ['none', 'github', '', workflow(`      - name: run ${CALL}\n        run: npm test`)],
  ['none', 'github', '', workflow(`      - run: ${CALL}\n        continue-on-error: true`)],
  ['unknown', 'github', '', workflow(`      - run: ${CALL}\n        if: github.actor == 'me'`)],
  ['unknown', 'github', '', workflow(`      - run: ${CALL}`, 'workflow_dispatch')],
  ['runs', 'gitlab', '', `law:\n  script:\n    - ${CALL}\n    - npm test\n`],
  ['none', 'gitlab', '', `law:\n  allow_failure: true\n  script: ${CALL}\n`],
  ['unknown', 'gitlab', '', `.law:\n  script: ${CALL}\n`],
  ['runs', 'azure', '', `steps:\n  - script: ${CALL}\n`],
  ['runs', 'azure', '', `steps:\n  - script: |\n      set -e\n      ${CALL}\n      npm test\n`],
  ['unknown', 'azure', '', `steps:\n  - script: |\n      ${CALL}\n      npm test\n`],
  ['none', 'azure', '', `steps:\n  - script: ${CALL}\n    continueOnError: true\n`],
  ['unknown', 'azure', '', `steps: [\n  ${CALL}`],
];

test('test 2742: a job of GitHub, GitLab or Azure is read step by step, each with its own folder and its own rule of failure', () => {
  for (const [state, kind, prefix, text] of CI) assert.equal(ciRead(kind, text, at(prefix)).state, state, `${kind} ${prefix}: ${text}`);
});

const local = (more: string): string => `repos:\n  - repo: local\n    hooks:\n      - id: lawcheck\n        entry: ${CALL}\n        language: system\n${more}`;

test('test 2743: a hook of pre-commit counts for the stages it names, and one of lefthook for its own key', () => {
  const stages: [State, State, string][] = [
    ['runs', 'runs', '        pass_filenames: false\n'],
    ['none', 'runs', '        pass_filenames: false\n        stages: [pre-push]\n'],
    ['none', 'runs', '        pass_filenames: false\n        stages: [push]\n'],
    ['runs', 'none', '        pass_filenames: false\n        stages: [commit]\n'],
    ['unknown', 'unknown', ''],
    ['unknown', 'unknown', '        pass_filenames: false\n        files: ^src/\n'],
  ];
  for (const [commit, push, more] of stages) {
    assert.deepEqual(['pre-commit', 'pre-push'].map((hook) => preCommitRead(local(more), hook, at('')).state), [commit, push], more);
  }
  const lefthook: [State, string, string][] = [
    ['runs', '', `pre-commit:\n  commands:\n    law:\n      run: ${CALL}\n`],
    ['runs', 'app', `pre-commit:\n  jobs:\n    - run: ${CALL}\n      root: app/\n`],
    ['none', '', `pre-push:\n  commands:\n    law:\n      run: ${CALL}\n`],
    ['none', '', `pre-commit:\n  commands:\n    law:\n      run: ${CALL} || true\n`],
    ['unknown', '', `pre-commit:\n  commands:\n    law:\n      run: ${CALL}\n      glob: "*.ts"\n`],
  ];
  for (const [state, prefix, text] of lefthook) assert.equal(lefthookRead('lefthook.yml', text, 'pre-commit', at(prefix)).state, state, text);
});
