import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

// The processes whose environment holds the mark, a variable and its value. Windows lets no process read another's environment, so none is found there.
export function processesMarked(mark: string): number[] {
  if (process.platform === 'darwin') return markedOnMac(mark);
  if (!existsSync('/proc/self/environ')) return [];
  const pids = readdirSync('/proc').map(Number);
  return pids.filter((pid) => Number.isInteger(pid) && pid !== process.pid && environmentHolds(pid, `${mark}\0`));
}

function environmentHolds(pid: number, entry: string): boolean {
  try {
    return readFileSync(`/proc/${pid}/environ`, 'latin1').includes(entry);
  } catch {
    // The process has ended, or belongs to another user, so it holds no mark of this run.
    return false;
  }
}

// macOS has no /proc; its ps shows a process's environment after its command with -E, and -ww keeps the line whole.
function markedOnMac(mark: string): number[] {
  const found: number[] = [];
  for (const line of environmentsOnMac().split('\n')) {
    const pid = Number.parseInt(line, 10);
    if (Number.isInteger(pid) && pid !== process.pid && (line.includes(`${mark} `) || line.endsWith(mark))) found.push(pid);
  }
  return found;
}

function environmentsOnMac(): string {
  try {
    return execFileSync('ps', ['-A', '-E', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    return String((error as { stdout?: unknown }).stdout ?? '');
  }
}
