// The time of making is in UTC ticks, so the guard can compare it with a time the tool took from its clock (ticksAt).
export const PROCESS_TABLE = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToUniversalTime().Ticks)" }';

// .NET ticks are 100 ns since 0001-01-01, and 621355968000000000 of them come before 1970-01-01.
export function ticksAt(ms: number): string {
  return String(BigInt(Math.floor(ms)) * 10000n + 621355968000000000n);
}

export function createdIn(table: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const line of table.split(/\r?\n/)) {
    const [pid, , created] = line.trim().split(' ');
    if (pid !== undefined && /^\d+$/.test(pid) && created !== undefined && created !== '') out.set(Number(pid), created);
  }
  return out;
}

// The processes whose trees the guard ends. floor is a time before every root was made: for a root the earlier list does not show, it stands in for the root's own time, and a process that holds the root's id then may be the root or a stranger, so nothing made after it is ended from the list. since gives, for a root the tool told the time of, a time before the root was made: a process an earlier list shows with the root's id made before it is an earlier holder of that id, and below the root nothing made before it is the root's.
export interface Roots {
  pids: number[];
  floor?: string;
  since?: Map<number, string>;
}

// Windows gives an ended process's id to a new one soon, so of the groups' trees in an earlier list only the processes that a later list shows with the same id and the same time of making may be killed.
export function stillListed(before: string, after: string, roots: Roots): number[] {
  const known = createdIn(before);
  const now = createdIn(after);
  const listed = new Set(
    roots.pids.flatMap((pid) => {
      const made = rootMade(known, pid, roots);
      return [...(made === known.get(pid) ? [pid] : []), ...madeBelow(before, pid, made)];
    }),
  );
  return [...listed].filter((pid) => known.has(pid) && now.get(pid) === known.get(pid));
}

// A process keeps the id of a parent that has ended, and Windows gives that id to a new one, so below a process only what was made after it is its own.
function madeBelow(table: string, root: number, rootMade: string | undefined): number[] {
  const made = createdIn(table);
  const children = childrenIn(table);
  const found: number[] = [];
  const queue: [number, string | undefined][] = [[root, rootMade]];
  const seen = new Set([root]);
  while (queue.length > 0) {
    const [pid, parentMade] = queue.shift()!;
    for (const child of children.get(pid) ?? []) {
      const childMade = made.get(child);
      if (seen.has(child)) continue;
      if (parentMade !== undefined && childMade !== undefined && earlier(childMade, parentMade)) continue;
      seen.add(child);
      found.push(child);
      queue.push([child, childMade]);
    }
  }
  return found;
}

// What the guard ends of the groups' trees when the tool has ended: what both lists show made at the same time, and what the list made after the end shows below a root. On Windows a root ends with the tool, which holds it in its job, and what the root started lives on below its id.
// gone is the time the guard learned that the tool had ended. A root the list no longer shows has ended with the tool, so what was made below its id from that time on is a later holder's, also when that holder has ended since and the id is free or another process's.
export function toEnd(before: string, after: string, roots: Roots & { gone?: string }): number[] {
  const known = createdIn(before);
  const now = { made: createdIn(after), children: childrenIn(after) };
  const found = new Set(stillListed(before, after, roots));
  for (const root of roots.pids) for (const pid of leftBelow(now, root, rootMade(known, root, roots), roots.gone)) found.add(pid);
  return [...found];
}

interface Listed {
  made: Map<number, string>;
  children: Map<number, number[]>;
}

// Windows gives an ended process's id to a new one, so below a process only what was made after it counts, and below a root whose id a later process holds only what was made before that one.
function leftBelow({ made, children }: Listed, root: number, rootWas: string | undefined, gone: string | undefined): number[] {
  const found: number[] = [];
  const queue: [number, string | undefined][] = [[root, rootWas]];
  const seen = new Set([root]);
  while (queue.length > 0) {
    const [pid, was] = queue.shift()!;
    const holder = made.get(pid);
    const ends = holder === was ? [] : [holder, pid === root ? gone : undefined];
    for (const child of children.get(pid) ?? []) {
      const childMade = made.get(child);
      if (seen.has(child) || !madeWithin(childMade, was, ends)) continue;
      seen.add(child);
      found.push(child);
      queue.push([child, childMade]);
    }
  }
  return found;
}

function madeWithin(made: string | undefined, start: string | undefined, ends: (string | undefined)[]): boolean {
  if (made === undefined) return true;
  if (start !== undefined && earlier(made, start)) return false;
  return ends.every((end) => end === undefined || earlier(made, end));
}

function rootMade(known: Map<number, string>, root: number, { floor, since }: Roots): string | undefined {
  const made = known.get(root);
  const started = since?.get(root);
  if (made !== undefined && (started === undefined || !earlier(made, started))) return made;
  if (floor === undefined || started === undefined) return started ?? floor;
  return earlier(floor, started) ? started : floor;
}

function earlier(a: string, b: string): boolean {
  return a.length !== b.length ? a.length < b.length : a < b;
}

function childrenIn(table: string): Map<number, number[]> {
  const children = new Map<number, number[]>();
  for (const line of table.split(/\r?\n/)) {
    const [child, parent] = line.trim().split(' ').map(Number);
    if (!Number.isInteger(child) || !Number.isInteger(parent) || child === parent) continue;
    children.set(parent!, [...(children.get(parent!) ?? []), child!]);
  }
  return children;
}

export function descendantsIn(table: string, root: number): number[] {
  const children = childrenIn(table);
  const found: number[] = [];
  const queue = [root];
  while (queue.length > 0) {
    for (const child of children.get(queue.shift()!) ?? []) {
      if (found.includes(child)) continue;
      found.push(child);
      queue.push(child);
    }
  }
  return found;
}
