import { ticksAt } from '../adapters/processes/process-table.js';
import type { Roots } from '../adapters/processes/process-table.js';
import type { GuardLine } from '../protocol/guard-lines.js';

export class Records {
  // The count of runners holding each id: two runners may get the same id one after the other, and the earlier one may be released after the later one started.
  readonly runners = new Map<number, number>();
  // Each group's root, with the time the tool took just before it started the root, when it said one: one entry per call, as two calls may get the same id.
  readonly groups = new Map<number, (number | undefined)[]>();
  readonly folders = new Set<string>();
  // When the tool saw the program of a call end, by the id and the start of that call.
  private readonly ends = new Map<string, number>();
  private lastAlive = 0;

  // The guard learns that the tool has ended only some time after it did, and Windows may give a root's id to a stranger in between, so the guard keeps the last time at which the tool surely ran.
  sawTool(at: number): void {
    this.lastAlive = Math.max(this.lastAlive, at);
  }

  takeEnd({ pid, started, at }: GuardLine & { about: 'end' }): void {
    this.sawTool(at);
    this.ends.set(callOf(pid, started), at);
  }

  // Of two calls that got the same id, the later one's program holds it, and what was made below it before that program is not known to be the tool's.
  roots(): Roots {
    const since = new Map<number, string>();
    const ended = new Map<number, string>();
    for (const [pid, calls] of this.groups) {
      const known = calls.filter((started) => started !== undefined);
      const latest = known.length === 0 ? undefined : Math.max(...known);
      if (latest !== undefined) since.set(pid, ticksAt(latest));
      const end = this.ends.get(callOf(pid, latest));
      if (end !== undefined) ended.set(pid, ticksAt(end));
    }
    return { pids: [...this.groups.keys()], since, ended, gone: ticksAt(this.lastAlive) };
  }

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

function callOf(pid: number, started: number | undefined): string {
  return `${pid} ${started}`;
}
