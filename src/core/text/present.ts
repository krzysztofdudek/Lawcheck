export function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('a value that the code takes to be there is missing');
  return value;
}
