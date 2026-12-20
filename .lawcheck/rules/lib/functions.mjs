import { below, fieldOf } from './tree.mjs';

const FUNCTIONS = new Set(['function_declaration', 'generator_function_declaration', 'function_expression', 'generator_function', 'arrow_function', 'method_definition']);
const LOOPS = ['for_statement', 'for_in_statement', 'while_statement', 'do_statement'];
const LEVELS = new Set(['if_statement', 'switch_statement', 'try_statement', ...LOOPS]);
const BRANCHES = new Set(['if_statement', 'switch_case', 'catch_clause', 'ternary_expression', ...LOOPS]);
const SHORT_CIRCUITS = new Set(['&&', '||', '??', '&&=', '||=', '??=']);

export function isFunction(node) {
  return FUNCTIONS.has(node.type);
}

const outsideFunctions = (node) => !isFunction(node);

function nameOf(node, parent, text) {
  const named = fieldOf(node, 'name') ?? fieldOf(parent, 'name') ?? fieldOf(parent, 'key');
  return named === undefined ? 'a function with no name' : text.slice(named.start, named.end);
}

function pathsOf(node) {
  let paths = 1;
  for (const { node: inner } of below(node, outsideFunctions)) {
    if (BRANCHES.has(inner.type) || (inner.field === 'operator' && SHORT_CIRCUITS.has(inner.type))) paths++;
  }
  return paths;
}

// An else if stands at the level of its if, as it is read.
function levelsOf(node) {
  let deepest = 0;
  for (const child of node.children.filter(outsideFunctions)) {
    const own = LEVELS.has(child.type) && node.type !== 'else_clause' ? 1 : 0;
    deepest = Math.max(deepest, own + levelsOf(child));
  }
  return deepest;
}

function parametersOf(node, text) {
  const list = fieldOf(node, 'parameters');
  if (list === undefined) return fieldOf(node, 'parameter') === undefined ? 0 : 1;
  // TypeScript's parameter this declares a type and takes no argument.
  return list.children.filter((child) => child.named && child.type !== 'comment' && !/^this\b/.test(text.slice(child.start, child.end))).length;
}

// Each function is measured without the paths and levels of the functions inside it, which are measured on their own. Its lines hold them, since they are read with it.
export function functionsOf(root, text) {
  const found = [];
  for (const { node, parent } of below(root)) {
    if (!isFunction(node)) continue;
    found.push({
      name: nameOf(node, parent, text),
      line: node.line,
      lines: text.slice(node.start, node.end).split('\n').length,
      paths: pathsOf(node),
      levels: levelsOf(node),
      parameters: parametersOf(node, text),
    });
  }
  return found;
}
