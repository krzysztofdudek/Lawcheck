# Findings in the pull request

A job that passes prints its warnings in its log, and nowhere else. A warning leaves the exit code at 0, so GitHub and GitLab show nothing on the pull request.

A plain check does not list its debt either. The first line of its text counts the findings that the changed files already held at the base, as `3 findings in debt`. Its JSON lists them in `findings` with `debt: true` and counts them in `summary.debt`. With `--full` or `--strict`, both also hold the findings of the files outside the change.

A short script turns the `--json` document ([JSON documents](json.md)) into what the service shows on the changed lines.

## 1. Annotate on GitHub

Save this script as `.github/lawcheck-annotations.mjs`. It prints one workflow command for each finding: `error` for a finding that blocks, `warning` for the other findings of the change, and `notice` for debt. It also prints the `next:` line, because `--json` replaces the text output that holds it. The JSON gives each path from the folder that holds `.lawcheck`, so the script asks git for that folder. The annotations then land on the right lines when the law sits below the top.

<!-- example: annotations-script -->
```js
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const data = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const property = (text) => data(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
const folder = execFileSync('git', ['rev-parse', '--show-prefix'], { encoding: 'utf8' }).replace(/\n$/, '');

const document = JSON.parse(readFileSync(0, 'utf8'));
for (const item of document.errors ?? document.findings ?? []) {
  const level = item.blocking === false ? (item.debt ? 'notice' : 'warning') : 'error';
  const properties = [`title=${property(item.code)}`];
  if (item.file) properties.push(`file=${property(folder + item.file)}`);
  if (item.line) properties.push(`line=${item.line}`);
  console.log(`::${level} ${properties.join(',')}::${data(item.message)}`);
}
if (document.next) console.log(`next: ${document.next.text}`);
```

In the script of the step `Check the change` of [the workflow](ci.md#_2-add-the-workflow), define this function first. Then replace each `npx --no-install lawcheck check` line with a call of it: `check_and_annotate --base "$base"`, and `check_and_annotate --full` for the root commit.

<!-- example: annotations-step -->
```sh
check_and_annotate() {
  report=$(mktemp)
  status=0
  npx --no-install lawcheck check "$@" --json > "$report" || status=$?
  node "$GITHUB_WORKSPACE/.github/lawcheck-annotations.mjs" < "$report"
  return "$status"
}
```

The function writes the JSON outside the checkout, so the report is not a changed file. A check that ends with exit 2 prints `lawcheck-error/1`, and the script annotates its errors too. GitHub limits the annotations it shows per step and per job. The log keeps every line.

## 2. Report code quality on GitLab

Save this script as `scripts/lawcheck-code-quality.mjs`. It writes the format of a GitLab code quality report: one entry for each finding, with a fingerprint that GitLab needs to tell findings apart. A finding for the whole file gets line 1. The script names each file from the top of the repository, as the script for GitHub does.

<!-- example: code-quality-script -->
```js
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const folder = execFileSync('git', ['rev-parse', '--show-prefix'], { encoding: 'utf8' }).replace(/\n$/, '');
const document = JSON.parse(readFileSync(0, 'utf8'));
const report = (document.findings ?? []).map((finding) => ({
  description: `${finding.code}: ${finding.message}`,
  check_name: finding.code,
  fingerprint: createHash('sha256').update(JSON.stringify([finding.code, finding.file, finding.line ?? null, finding.message])).digest('hex'),
  severity: finding.blocking ? 'critical' : finding.debt ? 'info' : 'minor',
  location: { path: folder + finding.file, lines: { begin: finding.line ?? 1 } },
}));
console.log(JSON.stringify(report, null, 2));
```

The job below extends the job of [Give the base on GitLab CI](ci.md#_6-give-the-base-on-gitlab-ci). It keeps the exit code of the check, and keeps the report as an artifact after an error too. A check that ends with exit 2 has no findings, so the report is an empty list.

<!-- example: gitlab-code-quality-job -->
```yaml
lawcheck-quality:
  variables:
    GIT_DEPTH: "0"
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - git fetch origin "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/remotes/origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - report=$(mktemp)
    - status=0
    - npx --no-install lawcheck check --json > "$report" || status=$?
    - node scripts/lawcheck-code-quality.mjs < "$report" > gl-code-quality-report.json
    - exit "$status"
  artifacts:
    when: always
    reports:
      codequality: gl-code-quality-report.json
```

## 3. Show the findings in GitHub code scanning

In [the workflow](ci.md#_2-add-the-workflow), add `security-events: write` to `permissions`. Add `--sarif "$RUNNER_TEMP/lawcheck.sarif"` to the check with `--full`, and `--full --sarif "$RUNNER_TEMP/lawcheck.sarif"` to the first check with `--base "$base"`. With the base's law alone, both checks with `--base` need them. Code scanning closes every alert that an upload lacks. With `--full`, the SARIF file holds the findings of every file. So this optional recipe makes each run an audit of the whole code. Then add this step ([SARIF 2.1.0](json.md#sarif-2-1-0)):

<!-- example: sarif-upload -->
```yaml
- name: Upload to code scanning
  if: ${{ !cancelled() }}
  uses: github/codeql-action/upload-sarif@v4
  with:
    sarif_file: ${{ runner.temp }}/lawcheck.sarif
    category: lawcheck
```

The upload step runs after exit 1 too. After exit 2, Lawcheck writes no file and the step fails. A private repository needs GitHub Code Security and `actions: read`.

## 4. Keep a result for each rule

`lawcheck check --tap` prints [TAP 14](commands.md#tap) with one line for each rule, so the log of the job shows which rules hold. It judges every file, and debt does not fail it.

Each rule of the law has one line, in the order of the law. After them stand six [codes](codes.md) of Lawcheck, always the same: `forbidden-use`, `untyped-file`, `uses-not-read` and the three codes of [waivers](waivers.md). A `not-reviewed` or a `too-large-to-review` stands on the line of its reviewer rule.

| Line | What it says |
|---|---|
| `ok` | no finding |
| `not ok` | a finding that makes the run exit 1. The block under it lists up to 50 such findings, and `more:` counts the rest |
| `not ok` with `# TODO` | findings that do not fail the run: an `advisory` rule, debt, other warnings, or files not read for uses. The reason counts them |
| `ok` with `# SKIP` | the line judged no file: no type lists the rule, no file has such a type, or the law has no `may_use` or `required` |

A line is a `not ok` with no `# TODO` exactly when it makes the run exit 1, and the exit code is that of `check --full` with the same flags. A missing review is such a finding when `check --full` fails on it: in a changed file, under an `enforced` rule. In a file outside the change it is debt, and its line has `# TODO`. With `--strict` debt is an error, so its line is a plain `not ok`. A reader that counts `# TODO` as skipped shows a rule with debt as skipped.

A run that ends with exit 2 prints `Bail out!` with the first error. When a script rule crashed, the results of the other rules come before it, and the line of the crashed rule is `not ok`. Otherwise the run prints no result for any rule, and only the first error, such as `Bail out! .lawcheck/law.yaml:3 law-invalid: unknown key 'rulez' at the top of the law`. A signal that comes while the results are being written cuts them short, with exit 2: fewer lines stand than the plan says. TAP prints no note and no `next:` line. `--tap` does not go with `--json` or with paths.

Add this step to [the workflow](ci.md#_2-add-the-workflow) after the check. It runs after a failed check too, and keeps the output as an artifact:

<!-- example: tap-steps -->
```yaml
- name: One result for each rule
  if: ${{ !cancelled() }}
  shell: bash
  run: npx --no-install lawcheck check --tap | tee "$RUNNER_TEMP/lawcheck.tap"
- name: Keep the results
  if: ${{ !cancelled() }}
  uses: actions/upload-artifact@v4
  with:
    name: lawcheck-tap
    path: ${{ runner.temp }}/lawcheck.tap
```

`shell: bash` keeps the exit code of the check behind the pipe. GitHub sets the base of a pull request itself; on a push, pass `--base "$BEFORE"` as the check step does.

Next: [A law shared by a team](team.md)
