import { isOutside } from './code.mjs';
import { below, fieldOf, textOf } from './tree.mjs';

const GLOBAL_OBJECTS = new Set(['globalThis', 'global', 'window', 'self']);
const BINDS = new Set([
  'variable_declarator name',
  'function_declaration name',
  'generator_function_declaration name',
  'function_expression name',
  'required_parameter pattern',
  'optional_parameter pattern',
  'arrow_function parameter',
  'catch_clause parameter',
  'for_in_statement left',
  'pair_pattern value',
  'assignment_pattern left',
  'array_pattern ',
  'rest_pattern ',
]);

function binds(node, parent) {
  if (node.type === 'shorthand_property_identifier_pattern') return true;
  return node.type === 'identifier' && BINDS.has(`${parent.type} ${node.field ?? ''}`);
}

function isRead(node, parent) {
  if (node.type === 'shorthand_property_identifier') return true;
  // typeof in a type asks for a shape and takes no value.
  return node.type === 'identifier' && parent.type !== 'type_query';
}

function ownNames(nodes, imports, text) {
  const imported = imports.flatMap((node) => [...below(node)]).filter(({ node }) => node.type === 'identifier');
  const bound = nodes.filter(({ node, parent }) => binds(node, parent));
  return new Set([...imported, ...bound].map(({ node }) => textOf(node, text)));
}

function fromPackage(node, text) {
  const source = fieldOf(node, 'source');
  if (source === undefined || !isOutside(textOf(source, text).slice(1, -1))) return [];
  const taken = [...below(node)].filter((at) => at.parent.type === 'import_specifier' && at.node.field === 'name');
  return taken.map((at) => ({ ...at, name: textOf(at.node, text) }));
}

// What a member, a subscript or a pattern takes from the object it reads.
function takenKeys(node) {
  if (fieldOf(node, 'object') !== undefined) return [fieldOf(node, 'property') ?? fieldOf(node, 'index')];
  return fieldOf(node, 'name').children.filter((child) => child.named).map((child) => fieldOf(child, 'key') ?? fieldOf(child, 'left') ?? child);
}

// Every name the file takes from outside itself, whatever it calls it then: one it imports from a package, one it takes from the global object, and one it reads and binds nowhere. Scopes are not read, so a name bound anywhere in the file is its own everywhere in it.
export function outsideNames(root, text) {
  const imports = root.children.filter((node) => node.type === 'import_statement');
  const nodes = [...below(root, (node) => node.type !== 'import_statement')];
  const own = ownNames(nodes, imports, text);
  const isGlobal = (node) => node?.type === 'identifier' && GLOBAL_OBJECTS.has(textOf(node, text)) && !own.has(textOf(node, text));
  const taken = nodes.flatMap(({ node, parent }) => {
    if (isRead(node, parent)) return own.has(textOf(node, text)) ? [] : [{ name: textOf(node, text), node, parent }];
    const from = fieldOf(node, 'object') ?? (node.type === 'variable_declarator' ? fieldOf(node, 'value') : undefined);
    if (!isGlobal(from)) return [];
    return takenKeys(node).map((key) => ({ name: textOf(key, text).replace(/^['"`]|['"`]$/g, ''), node, parent }));
  });
  return [...imports.flatMap((node) => fromPackage(node, text)), ...taken];
}
