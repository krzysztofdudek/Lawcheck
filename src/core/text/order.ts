// The order of UTF-16 code units, which is the same on every machine, where a locale's order is not.
export function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
