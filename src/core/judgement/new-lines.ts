// The numbers of the lines that the old text did not have. Equal lines at the start and at the end of both texts are the same lines; between them a line counts as old as often as the old text holds it there.
export function linesAdded(now: readonly string[], before: readonly string[]): Set<number> {
  let start = 0;
  while (start < now.length && start < before.length && now[start] === before[start]) start++;
  let end = 0;
  while (end < now.length - start && end < before.length - start && now[now.length - 1 - end] === before[before.length - 1 - end]) end++;
  const held = new Map<string, number>();
  for (const line of before.slice(start, before.length - end)) held.set(line, (held.get(line) ?? 0) + 1);
  const added = new Set<number>();
  now.slice(start, now.length - end).forEach((line, at) => {
    const left = held.get(line) ?? 0;
    if (left > 0) held.set(line, left - 1);
    else added.add(start + at + 1);
  });
  return added;
}
