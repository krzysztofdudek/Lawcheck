// The files that a recording is made from, by their paths in the repository where record.mjs runs them.
// The page's law lies in law/ and becomes .lawcheck/ only there, because Lawcheck takes the nearest .lawcheck/ as the law of whoever works in a folder.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, sep } from 'node:path';

const FOLDERS = { page: 'page', tests: 'tests', law: '.lawcheck' };

const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).split(sep).join('/'))
    .sort();

export function sources(root = import.meta.dirname) {
  const files = {};
  for (const [from, to] of Object.entries(FOLDERS)) {
    for (const name of filesIn(join(root, from))) files[`${to}/${name}`] = readFileSync(join(root, from, name), 'utf8');
  }
  return files;
}

export function hashOf(files, edits) {
  const hash = createHash('sha256');
  for (const [path, text] of Object.entries({ ...files, edits: JSON.stringify(edits) })) hash.update(`${path}\0${text}\0`);
  return hash.digest('hex').slice(0, 16);
}

// What the model answered about: the sentences it read, true and untrue, and the facts and the rule it judged them by.
// `files` hold the rule in prose too. An answer that is about other texts than these is no answer to what the page shows.
export function judgedOf(files, { edits, prose }, apply) {
  const [change] = edits.find(({ id }) => id === prose.of).changes;
  const read = [change.file, 'page/parts/check.js', 'page/facts/product.js', `.lawcheck/rules/${prose.rule}.md`].map((file) => files[file]);
  return createHash('sha256').update(JSON.stringify([apply(files[change.file], change), ...read])).digest('hex').slice(0, 16);
}

// Only at the start of a line, because edits.mjs also holds imports as texts that the agent writes.
const IMPORT = /^(?:import .*|\}) from '(\.[^']+)';$/gm;

// The file and everything it imports, by paths inside `files`.
export function closure(files, start, seen = new Set()) {
  if (seen.has(start)) return seen;
  if (files[start] === undefined) throw new Error(`site/landing: a module imports ${start}, and there is no such file`);
  seen.add(start);
  for (const [, target] of files[start].matchAll(IMPORT)) closure(files, posix.join(posix.dirname(start), target), seen);
  return seen;
}
