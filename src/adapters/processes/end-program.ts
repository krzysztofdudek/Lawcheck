import { spawnSync } from 'node:child_process';
import type { Env } from './find-program.js';
import { descendantsIn, PROCESS_TABLE } from './process-table.js';
import { powershell, systemProgram } from './start-program.js';

function descendants(env: Env, root: number): number[] {
  const listed = spawnSync(powershell(env), ['-NoProfile', '-NonInteractive', '-Command', PROCESS_TABLE], { encoding: 'utf8', windowsHide: true });
  return descendantsIn(listed.stdout ?? '', root);
}

function endWindowsTree(env: Env, pid: number): boolean {
  return spawnSync(systemProgram(env, 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).status === 0;
}

// orphans: on Windows the root of a tree can end before its children, and taskkill /T cannot find a tree whose root is gone, so the children are found by their parent's pid.
export function killTree(env: Env, pid: number, signal: NodeJS.Signals, orphans = false): boolean {
  if (process.platform === 'win32') {
    if (endWindowsTree(env, pid)) return true;
    const left = orphans ? descendants(env, pid) : [];
    for (const child of left) {
      try {
        process.kill(child, 'SIGKILL');
      } catch {
        // The process has already ended.
      }
    }
    return left.length > 0;
  }
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    // No group answers the signal: it has ended already, or it is not this user's to end.
    return false;
  }
}

// Once the tool has seen a program end, its id may be given to a new process: on Windows at once, and taskkill /T on it would end that process and what it started; elsewhere once no process of the group is left, and a kill of the group would end a new group of that number. So a group is ended by its id only while its program runs, and elsewhere once more when the tool sees the program end (programEnded).
export function killGroup(env: Env, pid: number, signal: NodeJS.Signals, running = true): boolean {
  if (!running) return false;
  return killTree(env, pid, signal);
}
