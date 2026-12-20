import { isFunction } from './functions.mjs';
import { below, fieldOf } from './tree.mjs';

export const KEEP = '; pass the state in, or hold it in an object the caller creates';
const AT_LOAD = 'when the module loads; make it a function';
const WRAPPERS = new Set(['as_expression', 'satisfies_expression', 'parenthesized_expression', 'non_null_expression']);
const STORES = new Set(['Set', 'Map', 'WeakMap', 'WeakSet']);
const MEMORY = /^(?:(?:Big)?(?:Int|Uint|Float)\d+(?:Clamped)?Array|(?:Shared)?ArrayBuffer)$/;
const CREATES = /^(?:[\w$]+\s*\.\s*)*(?:create|make|start|open|register|init|spawn|connect)[\w$]*$/;
const READS = /^(?:[\w$]+\s*\.\s*)*([\w$]+Sync)$/;
const CHANGING_CALLS = new Set(['set', 'add', 'delete', 'clear', 'push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin']);
const CHANGES = new Set(['assignment_expression', 'augmented_assignment_expression', 'update_expression', 'unary_expression', 'call_expression']);

export function unwrapped(value) {
  return WRAPPERS.has(value.type) ? unwrapped(value.children.find((child) => child.named && child.type !== 'comment')) : value;
}

function textOf(node, text) {
  return text.slice(node.start, node.end);
}

function partsOf(node) {
  return node.children.filter((child) => child.named && child.type !== 'comment');
}

function onlyEmptySlots(object) {
  return partsOf(object).every((part) => part.type === 'pair' && ['null', 'undefined'].includes(unwrapped(fieldOf(part, 'value')).type));
}

export function keeps(value, text) {
  if (value.type === 'object' && partsOf(value).length === 0) return 'empty object';
  if (value.type === 'object' && onlyEmptySlots(value)) return 'object of empty slots';
  if (value.type === 'array' && partsOf(value).length === 0) return 'empty array';
  if (value.type !== 'new_expression') return null;
  const made = textOf(fieldOf(value, 'constructor'), text);
  const given = fieldOf(value, 'arguments');
  const filled = given !== undefined && partsOf(given).length > 0;
  if (STORES.has(made)) return filled ? null : made;
  return MEMORY.test(made) && !(filled && partsOf(given)[0].type === 'array') ? made : null;
}

function calledAtLoad(value) {
  const inner = [...below(value, (node) => !isFunction(node))].map(({ node }) => node);
  return [value, ...inner].filter((node) => node.type === 'call_expression').map((call) => unwrapped(fieldOf(call, 'function')));
}

export function computes(value, text) {
  if (isFunction(value)) return null;
  if (value.type === 'await_expression') return `computes NAME with await ${AT_LOAD}`;
  const called = calledAtLoad(value);
  if (called.some(isFunction)) return `computes NAME by running a function ${AT_LOAD}`;
  const read = called.map((callee) => READS.exec(textOf(callee, text))?.[1]).find((name) => name !== undefined);
  if (read !== undefined) return `computes NAME with ${read} ${AT_LOAD}`;
  const maker = value.type === 'call_expression' ? fieldOf(value, 'function') : value.type === 'new_expression' ? fieldOf(value, 'constructor') : undefined;
  const made = maker === undefined ? '' : textOf(maker, text);
  return CREATES.test(made) ? `creates NAME with ${made.replace(/\s+/g, '')} ${AT_LOAD}` : null;
}

function ownerOf(node) {
  if (node.type === 'identifier') return node;
  const object = node.type === 'member_expression' || node.type === 'subscript_expression' || node.type === 'non_null_expression' ? (fieldOf(node, 'object') ?? node.children[0]) : undefined;
  return object === undefined ? undefined : ownerOf(object);
}

function changedBy(node, text) {
  if (node.type === 'call_expression') {
    const callee = fieldOf(node, 'function');
    const method = callee.type === 'member_expression' ? textOf(fieldOf(callee, 'property'), text) : '';
    return CHANGING_CALLS.has(method) ? ownerOf(callee) : undefined;
  }
  if (node.type === 'unary_expression' && fieldOf(node, 'operator').type !== 'delete') return undefined;
  const target = fieldOf(node, 'left') ?? fieldOf(node, 'argument');
  return target.type === 'identifier' ? undefined : ownerOf(target);
}

// Scopes are not read, so a local name that shadows a constant is taken for the constant.
export function changesOf(root, text) {
  const changes = new Map();
  for (const { node } of below(root)) {
    const owner = CHANGES.has(node.type) ? changedBy(node, text) : undefined;
    if (owner === undefined) continue;
    const name = textOf(owner, text);
    if (!changes.has(name)) changes.set(name, node.line);
  }
  return changes;
}
