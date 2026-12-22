import { isFunction } from './lib/functions.mjs';
import { below, fieldOf, rootOf, textOf } from './lib/tree.mjs';

const FIX = 'use the error, or say why it may go in a comment inside the catch or on the line above its statement';
const STATEMENT = /_statement$|^lexical_declaration$/;

function hasComment(node, text) {
  if (node === undefined) return false;
  const own = (inner) => inner.type !== 'catch_clause' && handlerOf(inner, text) === null;
  return [...below(node, own)].some(({ node: inner }) => inner.type === 'comment');
}

function names(node, text) {
  if (node === undefined) return [];
  if (node.type === 'identifier') return [textOf(node, text)];
  const inside = [...below(node)].map(({ node: inner }) => inner);
  const named = inside.filter((inner) => /^(?:identifier|shorthand_property_identifier_pattern)$/.test(inner.type));
  return named.map((inner) => textOf(inner, text));
}

function reads(body, name, text) {
  if (body === undefined) return false;
  const all = [body, ...[...below(body)].map(({ node }) => node)];
  return all.some((node) => /^(?:identifier|shorthand_property_identifier)$/.test(node.type) && textOf(node, text) === name);
}

function drops(taken, body, text) {
  return names(taken, text).every((name) => !reads(body, name, text));
}

function handlerOf(call, text) {
  if (call.type !== 'call_expression') return null;
  const callee = fieldOf(call, 'function');
  const property = callee?.type === 'member_expression' ? fieldOf(callee, 'property') : undefined;
  if (property === undefined || textOf(property, text) !== 'catch') return null;
  const handler = fieldOf(call, 'arguments')?.children.find((child) => child.named && child.type !== 'comment');
  return handler !== undefined && isFunction(handler) ? handler : null;
}

function dropped(node, text) {
  if (node.type === 'catch_clause' && drops(fieldOf(node, 'parameter'), fieldOf(node, 'body'), text)) {
    return { inside: node, what: 'catches an error and drops it without a word' };
  }
  const handler = handlerOf(node, text);
  if (handler === null || !drops(fieldOf(handler, 'parameter') ?? fieldOf(handler, 'parameters'), fieldOf(handler, 'body'), text)) return null;
  return { inside: fieldOf(node, 'arguments'), what: 'drops the failure of a promise without a word' };
}

function endLine(node, text) {
  return node.line + textOf(node, text).split('\n').length - 1;
}

function walk(node, holders, visit) {
  for (const child of node.children) {
    visit(child, holders);
    walk(child, STATEMENT.test(child.type) ? [...holders, child] : holders, visit);
  }
}

export async function check({ files: [file] }) {
  const root = await rootOf(file);
  if (root === null) return [];
  const comments = new Set([...below(root)].filter(({ node }) => node.type === 'comment').map(({ node }) => endLine(node, file.text)));
  const found = [];
  walk(root, [], (node, holders) => {
    const drop = dropped(node, file.text);
    const holder = holders.at(-1);
    if (drop === null || hasComment(drop.inside, file.text) || (holder !== undefined && comments.has(holder.line - 1))) return;
    found.push({ line: node.line, message: `${drop.what}; ${FIX}` });
  });
  return found;
}
