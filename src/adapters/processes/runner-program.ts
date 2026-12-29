import { fork, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { packageDir, RUNNER, yamlLibrary } from '../own-files/package.js';

export type RunnerProcess = ChildProcess;

// Node's permission model does not reach node:sqlite (Node 24.0 to 26.13 at least), which opens, attaches and writes any database the user can, so the runner starts without it.
function runnerArgs(root: string): string[] {
  return ['--permission', `--allow-fs-read=${root}`, `--allow-fs-read=${packageDir()}`, `--allow-fs-read=${yamlLibrary().folder}`, '--no-experimental-sqlite'];
}

export function forkRunner(run: { root: string }): RunnerProcess {
  return fork(RUNNER, [yamlLibrary().entry], {
    execArgv: runnerArgs(run.root),
    env: {},
    cwd: run.root,
    serialization: 'advanced',
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
}

// The runner printed why it did not start on the tool's standard error; starting it once more without a channel, which a sound runner ends at once, gives that line to the message.
export function whyNotStarted(root: string, ended: string): string {
  const args = [...runnerArgs(root), RUNNER, yamlLibrary().entry];
  const probe = spawnSync(process.execPath, args, { cwd: root, env: {}, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], timeout: 10_000 });
  const lines = (probe.stderr ?? '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const said = lines.find((line) => /^(\w*Error\b|node: )/.test(line)) ?? lines[0];
  return `the runner of script rules did not start: ${said ?? ended}`;
}
