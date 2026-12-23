import { outsideNames } from './lib/names.mjs';
import { below, fieldOf, rootOf, textOf } from './lib/tree.mjs';

const TIMED = new Set(['setTimeout', 'setInterval', 'setImmediate', 'Atomics']);
const TIMERS_MODULE = /^['"`](?:node:)?timers(?:\/promises)?['"`]$/;

// The harness is where a test meets time. The other folders hold programs, which are no tests.
const OUTSIDE = /^tests\/(?:harness|agent|coverage|real|release)\//;

function importsOfTimers(root, text) {
  return [...below(root)].flatMap(({ node, parent }) => {
    const source = node.type === 'import_statement' ? fieldOf(node, 'source') : node.type === 'string' && parent.type === 'arguments' ? node : undefined;
    return source !== undefined && TIMERS_MODULE.test(textOf(source, text)) ? [{ line: node.line, name: 'node:timers' }] : [];
  });
}

export async function check({ files: [file] }) {
  if (OUTSIDE.test(file.path)) return [];
  const root = await rootOf(file);
  if (root === null) return [];
  const taken = outsideNames(root, file.text).filter((at) => TIMED.has(at.name) && at.parent.type !== 'import_specifier');
  const found = [...taken.map(({ node, name }) => ({ line: node.line, name })), ...importsOfTimers(root, file.text)];
  const once = new Map(found.map((one) => [`${one.line} ${one.name}`, one]));
  return [...once.values()].map(({ line, name }) => ({ line, message: `takes ${name} in a test; wait for what the test asks for, or meet time through tests/harness/time.ts` }));
}
