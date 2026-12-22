import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { judge } from '../harness/merge.ts';
import { ROOT } from '../harness/sets.ts';
import { MARK } from './gate.ts';
import { chosenParts } from './parts.ts';

// Every part of the gate on macOS, one after another on this Mac, with the package a run of the gate built; green, they leave the mark that the run takes in place of its own. It needs npm ci, a clean checkout at the commit of the run, and gh signed in.
const [run] = process.argv.slice(2);
if (run === undefined || process.platform !== 'darwin') {
  console.error('usage, on macOS: node tests/release/macos-set.ts <the number of the run of release-gate.yml>');
  process.exit(2);
}
const read = (program: string, args: string[]): string => execFileSync(program, args, { cwd: ROOT, encoding: 'utf8' }).trim();
const repository = read('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
const commit = read('gh', ['api', `repos/${repository}/actions/runs/${run}`, '--jq', '.head_sha']);
if (read('git', ['rev-parse', 'HEAD']) !== commit || read('git', ['status', '--porcelain']) !== '') throw new Error(`this checkout is not ${commit}, the commit of the run, or it holds changes`);

const home = mkdtempSync(join(tmpdir(), 'lawcheck-macos-set-'));
try {
  for (const folder of ['package', 'dist']) {
    rmSync(join(ROOT, folder), { recursive: true, force: true });
    read('gh', ['run', 'download', run, '--name', folder, '--dir', folder]);
  }
  // A prefix of its own, so the parts that install the package leave the programs of this Mac as they are.
  const env = { ...process.env, npm_config_prefix: join(home, 'npm'), PATH: `${join(home, 'npm', 'bin')}:${process.env.PATH}`, LAWCHECK_TOOL_STARTED: '1', LAWCHECK_RECORD: join(home, 'shards') };
  const red = chosenParts({ jobs: '', tests: '', os: 'macos-latest' }).filter((part) => spawnSync(part.run, { cwd: ROOT, env, shell: true, stdio: 'inherit' }).status !== 0).map((part) => part.name);
  const { text, failed } = await judge(join(home, 'shards'), 'darwin');
  console.log(text);
  if (failed || red.length > 0) throw new Error(`red on this Mac, so no mark: ${red.join(', ') || 'the shards as one run'}`);
  read('gh', ['api', `repos/${repository}/statuses/${commit}`, '-f', 'state=success', '-f', `context=${MARK}`, '-f', `description=Every macOS part of run ${run} on a Mac of the owner`]);
  console.log(`${commit} has the mark "${MARK}"; run the job "release gate" of run ${run} again`);
} finally {
  rmSync(home, { recursive: true, force: true });
}
