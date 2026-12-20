import { isFunction } from './functions.mjs';
import { below, fieldOf } from './tree.mjs';

export const KEEP = '; pass the state in, or hold it in an object the caller creates';
const AT_LOAD = 'when the module loads; make it a function';
const WRAPPERS = new Set(['as_expression', 'satisfies_expression', 'parenthesized_expression', 'non_null_expression']);
const STORES = new Set(['Set', 'Map', 'WeakMap', 'WeakSet']);
const MEMORY = /^(?:(?:Big)?(?:Int|Uint|Float)\d+(?:Clamped)?Array|(?:Shared)?ArrayBuffer)$/;
// startsWith of a string asks a question and starts nothing.
const CREATES = /^(?!startsWith$)(?:create|make|start|open|register|init|spawn|connect)/;
const READS = /Sync$/;
const FIELDS = new Set(['public_field_definition', 'field_definition']);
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

// A field of an instance gets its value when the class is used, as the body of a function runs when it is called.
function runsLater(node) {
  return isFunction(node) || (FIELDS.has(node.type) && !node.children.some((child) => child.type === 'static'));
}

function handedTo(call) {
  if (call.type !== 'call_expression' && call.type !== 'new_expression') return [];
  const given = fieldOf(call, 'arguments');
  return given === undefined ? [] : partsOf(given).map(unwrapped).filter(isFunction);
}

// A call may run a function it is handed at once, as map and filter do, and the tree does not tell which calls do, so each such function counts as run.
function runAtLoad(value) {
  const run = [value, ...[...below(value, (node) => !runsLater(node))].map(({ node }) => node)];
  return [...run, ...run.flatMap(handedTo).flatMap(runAtLoad)];
}

function lastName(callee, text) {
  return textOf(fieldOf(callee, 'property') ?? callee, text);
}

function shown(callee, text) {
  const whole = textOf(callee, text).replace(/\s+/g, '');
  return /^[\w$.]+$/.test(whole) ? whole : lastName(callee, text);
}

export function computes(value, text) {
  if (isFunction(value)) return null;
  const run = runAtLoad(value);
  if (run.some((node) => node.type === 'await_expression')) return `computes NAME with await ${AT_LOAD}`;
  const called = run.filter((node) => node.type === 'call_expression').map((call) => unwrapped(fieldOf(call, 'function')));
  if (called.some(isFunction)) return `computes NAME by running a function ${AT_LOAD}`;
  const read = called.find((callee) => READS.test(lastName(callee, text)));
  if (read !== undefined) return `computes NAME with ${lastName(read, text)} ${AT_LOAD}`;
  const made = run.filter((node) => node.type === 'new_expression').map((node) => fieldOf(node, 'constructor'));
  const maker = [...called, ...made].find((callee) => CREATES.test(lastName(callee, text)));
  return maker === undefined ? null : `creates NAME with ${shown(maker, text)} ${AT_LOAD}`;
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
