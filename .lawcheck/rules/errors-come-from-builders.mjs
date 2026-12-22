import { readFileSync } from 'node:fs';
import { below, fieldOf, rootOf, textOf } from './lib/tree.mjs';

const TABLE = 'src/core/report/codes.ts';
const CODE = /^\s*'?([a-z]+(?:-[a-z]+)*)'?: \{ kind: 'exit 2'/gm;
// Node's permission model lets src/bin.cts load and refuses every module it would import, so it writes its one error by hand.
const ALONE = new Set(['src/bin.cts']);
const ERROR_FIX = 'build it with errorItem or the builder of its code in src/core/report/errors.ts';
const NEXT_FIX = 'build it with thenRun, thenCheck, thenAgain or andThen of src/core/report/next-steps.ts';

function errorCodes() {
  const codes = new Set([...readFileSync(TABLE, 'utf8').matchAll(CODE)].map((found) => found[1]));
  if (codes.size === 0) throw new Error(`${TABLE} names no code of kind exit 2 in the form this rule reads, so it cannot judge`);
  return codes;
}

function keyOf(part, text) {
  if (part.type === 'shorthand_property_identifier') return textOf(part, text);
  const key = part.type === 'pair' ? fieldOf(part, 'key') : undefined;
  return key === undefined ? null : textOf(key, text).replace(/^['"]|['"]$/g, '');
}

const ERROR_KEYS = new Set(['code', 'file', 'line', 'message', 'next', 'command']);

function errorWritten(object, text, codes) {
  const parts = object.children.filter((child) => child.named);
  const keys = parts.filter((part) => part.type !== 'spread_element' && part.type !== 'comment').map((part) => keyOf(part, text));
  if (!keys.includes('file') || !keys.includes('code')) return null;
  const pair = parts.find((part) => part.type === 'pair' && keyOf(part, text) === 'code');
  const value = pair === undefined ? null : fieldOf(pair, 'value');
  const strings = value === null ? [] : [...below(value)].map(({ node }) => node).filter((node) => node.type === 'string_fragment');
  const named = strings.map((node) => textOf(node, text)).find((code) => codes.has(code));
  if (named !== undefined) return `the error ${named}`;
  if (value?.type === 'string') return null;
  return keys.includes('message') && keys.every((key) => ERROR_KEYS.has(key)) ? 'an error whose code comes from a value' : null;
}

export async function check({ files: [file] }) {
  if (file.type === 'report' || ALONE.has(file.path)) return [];
  const root = await rootOf(file);
  if (root === null) return [];
  const codes = errorCodes();
  const found = [];
  for (const { node } of below(root)) {
    const error = node.type === 'object' ? errorWritten(node, file.text, codes) : null;
    if (error !== null) found.push({ line: node.line, message: `writes ${error} by hand; ${ERROR_FIX}` });
    if ((node.type === 'string' || node.type === 'template_string') && textOf(node, file.text).includes('then run ')) {
      found.push({ line: node.line, message: `writes a next step that runs a command by hand; ${NEXT_FIX}` });
    }
  }
  return found;
}
