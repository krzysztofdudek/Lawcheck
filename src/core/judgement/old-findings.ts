import { present } from '../text/present.js';

export interface Comparable {
  // The path under which the two texts are compared: a finding of the old text carries the path the file has now.
  file: string;
  // The id of the rule, or the code of a finding no rule made.
  rule: string;
  // With {amount} where the number stands, so that two numbers give one message.
  message: string;
  // Larger is worse.
  amount?: number;
  line?: number;
}

export interface Compared<T> {
  finding: T;
  old: boolean;
  // For a new finding with an amount: the smaller amount the old text held under the same message.
  before: number | null;
}

interface Item<T> {
  finding: T;
  at: number;
  amount: number;
  line: number;
  onNewLine: boolean;
}

const findingKey = (found: Comparable): string => JSON.stringify([found.file, found.rule, found.message, found.amount !== undefined]);

function itemOf<T extends Comparable>(finding: T, at: number, newLines: ReadonlyMap<string, ReadonlySet<number>>): Item<T> {
  const line = finding.line ?? 0;
  return { finding, at, amount: finding.amount ?? 0, line, onNewLine: newLines.get(finding.file)?.has(line) === true };
}

function firstAtLeast(sorted: number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (present(sorted[middle]) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The places of a list that are not taken. Each taken one points at a later place, so a file with a hundred thousand equal findings needs no walk over them for each.
class FreePlaces {
  private readonly next: number[];

  constructor(length: number) {
    this.next = Array.from({ length: length + 1 }, (_, at) => at);
  }

  // The first free place from this one on, or the length of the list.
  from(at: number): number {
    let place = at;
    for (let next = present(this.next[place]); next !== place; next = present(this.next[place])) {
      const after = present(this.next[next]);
      this.next[place] = after;
      place = after;
    }
    return place;
  }

  take(at: number): void {
    this.next[at] = at + 1;
  }
}

// Taking the smallest old amount that covers leaves the most for those still to come, so this covers as many as any pairing can,
// and among those pairings the one that covers the items earliest in the order.
function compareGroup<T extends Comparable>(now: Item<T>[], oldAmounts: number[], answer: Compared<T>[]): void {
  const left = [...oldAmounts].sort((a, b) => a - b);
  const order = [...now].sort((a, b) => Number(a.onNewLine) - Number(b.onNewLine) || b.amount - a.amount || a.line - b.line);
  const uncovered: Item<T>[] = [];
  const free = new FreePlaces(left.length);
  for (const item of order) {
    const index = free.from(firstAtLeast(left, item.amount));
    const old = index < left.length && present(left[index]) >= item.amount;
    if (old) free.take(index);
    else uncovered.push(item);
    answer[item.at] = { finding: item.finding, old, before: null };
  }
  // Every old amount left is smaller than every uncovered one above it, so the largest goes to the largest.
  uncovered.sort((a, b) => b.amount - a.amount || a.line - b.line);
  const unused = left.filter((_, at) => free.from(at) === at);
  for (const item of uncovered) present(answer[item.at]).before = unused.pop() ?? null;
}

// Says of each finding of the new texts whether the old texts held it, in the order given. newLines names the lines each file did not have.
export function compareFindings<T extends Comparable>(
  now: readonly T[],
  before: readonly Comparable[],
  newLines: ReadonlyMap<string, ReadonlySet<number>>,
): Compared<T>[] {
  const oldAmounts = new Map<string, number[]>();
  for (const found of before) {
    const key = findingKey(found);
    const amounts = oldAmounts.get(key) ?? [];
    if (!Number.isNaN(found.amount)) amounts.push(found.amount ?? 0);
    oldAmounts.set(key, amounts);
  }
  const groups = new Map<string, Item<T>[]>();
  now.forEach((finding, at) => {
    const key = findingKey(finding);
    const items = groups.get(key) ?? [];
    items.push(itemOf(finding, at, newLines));
    groups.set(key, items);
  });
  const answer: Compared<T>[] = [];
  for (const [key, items] of groups) compareGroup(items, oldAmounts.get(key) ?? [], answer);
  return answer;
}
