import type { GuardLine } from '../protocol/guard-lines.js';

// What the tool told the guard of and has not taken back.
export class Records {
  // The count of runners holding each id: two runners may get the same id one after the other, and the earlier one may be released after the later one started.
  readonly runners = new Map<number, number>();
  // Each group's root, with the time the tool took just before it started the root, when it said one: one entry per call, as two calls may get the same id.
  readonly groups = new Map<number, (number | undefined)[]>();
  readonly folders = new Set<string>();

  takeFolder({ adding, path }: GuardLine & { about: 'folder' }): void {
    if (adding) this.folders.add(path);
    else this.folders.delete(path);
  }

  takeRunner({ adding, pid }: GuardLine & { about: 'runner' }): void {
    const { runners } = this;
    if (adding) runners.set(pid, (runners.get(pid) ?? 0) + 1);
    else if ((runners.get(pid) ?? 0) > 1) runners.set(pid, runners.get(pid)! - 1);
    else runners.delete(pid);
  }

  takeGroup({ adding, pid, started }: GuardLine & { about: 'group' }): void {
    const { groups } = this;
    const calls = groups.get(pid) ?? [];
    if (adding) groups.set(pid, [...calls, started]);
    else if (calls.includes(started)) {
      calls.splice(calls.indexOf(started), 1);
      if (calls.length === 0) groups.delete(pid);
    }
  }
}
