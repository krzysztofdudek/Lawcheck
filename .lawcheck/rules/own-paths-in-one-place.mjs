import { bare } from './lib/code.mjs';

const READERS = ['tool', 'own-files'];
const META = /(?<![\w$.])import\s*\.\s*meta(?![\w$])/;
const message = "reads import.meta; src/adapters/own-files/ computes every path into Lawcheck's own folder, so ask it";

export function check({ files: [file] }) {
  if (READERS.includes(file.type)) return [];
  return file.lines.flatMap((text, index) => (META.test(bare(text)) ? [{ line: index + 1, message }] : []));
}
