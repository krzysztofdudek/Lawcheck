import { present } from './present.js';
export function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = present(row[0]);
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = present(row[j]);
      row[j] = Math.min(above + 1, present(row[j - 1]) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return present(row[b.length]);
}

export function nearestKey(key: string, known: string[]): string | null {
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of known) {
    const d = distance(key, candidate);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

export function nearPart(word: string, known: string[]): string {
  const near = nearestKey(word, known);
  return near === null ? '' : ` (did you mean '${near}'?)`;
}
