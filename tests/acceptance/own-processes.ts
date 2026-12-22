import { alive } from './helpers.ts';

export function ownProcesses() {
  const ids = new Set<number>();
  const dead = new Set<number>();
  return {
    own(...pids: number[]): void {
      for (const pid of pids) {
        dead.delete(pid);
        ids.add(pid);
      }
    },
    // The system may give the id of a process that has ended to a new one, so an id once seen dead is never asked about or ended again.
    gone(pid: number): boolean {
      if (dead.has(pid)) return true;
      if (alive(pid)) return false;
      ids.delete(pid);
      dead.add(pid);
      return true;
    },
    end(): void {
      for (const pid of ids) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Already ended.
        }
      }
      ids.clear();
    },
  };
}
