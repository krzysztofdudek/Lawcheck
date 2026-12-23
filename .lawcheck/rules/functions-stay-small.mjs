import { functionsOf } from './lib/functions.mjs';
import { rootOf } from './lib/tree.mjs';

const LIMITS = [
  { key: 'lines', most: 60, says: 'lines', fix: 'move a step of it into a function with a name' },
  { key: 'paths', most: 15, says: 'paths through it', fix: 'move a decision of it into a function with a name' },
  { key: 'levels', most: 3, says: 'levels of nesting', fix: 'return early, or move the inner level into a function with a name' },
  { key: 'parameters', most: 4, says: 'parameters', fix: 'pass what belongs together as one object' },
];

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  return functionsOf(root, file.text).flatMap((measured) =>
    LIMITS.filter(({ key, most }) => measured[key] > most).map(({ key, most, says, fix }) => ({
      line: measured.line,
      amount: measured[key],
      message: `${measured.name} has {amount} ${says}, and the most is ${most}; ${fix}`,
    })),
  );
}
