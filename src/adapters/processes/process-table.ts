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
// gone is the last time the tool was known to run, and ended the time the tool saw a root end. Windows gives no process the id of another while a handle to that one is open, and a tool whose worker runs holds a handle to each root until it has told the guard of the root's end. So before the root's time in ended, or else before gone, the id is taken for the root's, and from then on for a stranger's. A run that a signal or a limit stops ends its worker first, which closes the handles and tells of no end, while the main thread still runs for up to WORKER_END_MS: a stranger that takes the id of an ended root in that time is taken for the root.
export interface Roots {
  pids: number[];
  floor?: string;
  since?: Map<number, string>;
  gone?: string;
  ended?: Map<number, string>;
}

interface Listed {
  made: Map<number, string>;
  children: Map<number, number[]>;
}

// until is unset for a root the later list still shows: it held its id all along, so all that is below it is its own.
interface Root {
  pid: number;
  was: string | undefined;
  until: string | undefined;
}

// Windows gives an ended process's id to a new one soon, so of the groups' trees in an earlier list only the processes that a later list shows with the same id and the same time of making may be killed.
export function stillListed(before: string, after: string, roots: Roots): number[] {
  const known = listedIn(before);
  const now = listedIn(after);
  const listed = new Set(
    rootsOf(known, now, roots).flatMap((root) => [...(root.was === known.made.get(root.pid) ? [root.pid] : []), ...below(known, root)]),
  );
  return [...listed].filter((pid) => stillHolds(known, now, pid));
}

// What the guard ends of the groups' trees when the tool has ended: what both lists show made at the same time, and what the list made after the end shows below a root. On Windows a root ends with the tool, which holds it in its job, and what the root started lives on below its id.
export function toEnd(before: string, after: string, roots: Roots): number[] {
  const now = listedIn(after);
  const left = rootsOf(listedIn(before), now, roots).flatMap((root) => below(now, root));
  return [...new Set([...stillListed(before, after, roots), ...left])];
}

// The processes of these that both lists show with the same id and the same time of making, made before gone: the id of one made later may be a stranger's.
export function inBoth(before: string, after: string, pids: number[], gone?: string): number[] {
  const known = listedIn(before);
  const now = listedIn(after);
  return pids.filter((pid) => stillHolds(known, now, pid) && madeWithin(known.made.get(pid), undefined, [gone]));
}

function stillHolds(known: Listed, now: Listed, pid: number): boolean {
  const made = known.made.get(pid);
  return made !== undefined && now.made.get(pid) === made;
}

function listedIn(table: string): Listed {
  return { made: createdIn(table), children: childrenIn(table) };
}

function rootsOf(known: Listed, now: Listed, roots: Roots): Root[] {
  return roots.pids.map((pid) => {
    const until = roots.ended?.get(pid) ?? roots.gone;
    const was = rootMade(known.made.get(pid), { floor: roots.floor, started: roots.since?.get(pid), until });
    return { pid, was, until: was !== undefined && now.made.get(pid) === was ? undefined : until };
  });
}

// A process keeps the id of a parent that has ended, and Windows gives that id to a new one, so below a process only what was made after it is its own, and below a root whose id a later process holds only what was made before that one.
function below({ made, children }: Listed, root: Root): number[] {
  const holder = made.get(root.pid);
  const later = holder !== undefined && (root.was === undefined || earlier(root.was, holder)) ? holder : undefined;
  const found: number[] = [];
  const seen = new Set([root.pid]);
  const queue = [{ pid: root.pid, from: root.was, ends: [later, root.until] }];
  while (queue.length > 0) {
    const { pid, from, ends } = queue.shift()!;
    for (const child of children.get(pid) ?? []) {
      const childMade = made.get(child);
      if (seen.has(child) || !madeWithin(childMade, from, ends)) continue;
      seen.add(child);
      found.push(child);
      queue.push({ pid: child, from: childMade, ends: [] });
    }
  }
  return found;
}

// A list that gives no time for a process cannot tell whose it is.
function madeWithin(made: string | undefined, start: string | undefined, ends: (string | undefined)[]): boolean {
  if (made === undefined) return false;
  if (start !== undefined && earlier(made, start)) return false;
  return ends.every((end) => end === undefined || earlier(made, end));
}

// An earlier list is no proof by itself: it may have been printed after Windows had already given a root's id to a stranger.
function rootMade(made: string | undefined, { floor, started, until }: Record<'floor' | 'started' | 'until', string | undefined>): string | undefined {
  if (made !== undefined && madeWithin(made, started, [until])) return made;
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
