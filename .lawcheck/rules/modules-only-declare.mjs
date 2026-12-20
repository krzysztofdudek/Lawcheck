import { changesOf, computes, KEEP, keeps, unwrapped } from './lib/state.mjs';
import { fieldOf, rootOf } from './lib/tree.mjs';

// A program and a thread start when they load.
const PROGRAMS = ['tool', 'runner', 'runner-unmoved', 'guard', 'parser', 'plugin-program'];
const DECLARES = new Set(['import_statement', 'export_statement', 'function_declaration', 'generator_function_declaration', 'function_signature', 'interface_declaration', 'type_alias_declaration', 'enum_declaration', 'ambient_declaration', 'empty_statement', 'comment', 'hash_bang_line']);
const CLASSES = new Set(['class_declaration', 'abstract_class_declaration', 'class']);
const FIELDS = new Set(['public_field_definition', 'field_definition']);
const RUNS = 'runs a statement when the module loads; put it in a function that a program calls';

function ofClass(node, text) {
  const findings = [];
  for (const member of fieldOf(node, 'body').children) {
    if (member.type === 'class_static_block') findings.push({ line: member.line, message: RUNS });
    if (!FIELDS.has(member.type) || !member.children.some((child) => child.type === 'static')) continue;
    const name = fieldOf(member, 'name') ?? fieldOf(member, 'property');
    const value = fieldOf(member, 'value');
    const fixed = member.children.some((child) => child.type === 'readonly');
    const keptEmpty = value !== undefined && keeps(unwrapped(value), text) !== null;
    if (!fixed || keptEmpty) findings.push({ line: member.line, message: `keeps the static field ${text.slice(name.start, name.end)} between calls${KEEP}` });
  }
  return findings;
}

function ofVariables(node, text, changes) {
  const constant = node.children.some((child) => child.type === 'const');
  return node.children.filter((child) => child.type === 'variable_declarator').flatMap((declared) => {
    const at = fieldOf(declared, 'name');
    const name = text.slice(at.start, at.end);
    const value = fieldOf(declared, 'value');
    const message = constant && value !== undefined ? constantProblem(name, unwrapped(value), text, changes) : `keeps the variable ${name} between calls${KEEP}`;
    return message === null ? [] : [{ line: declared.line, message }];
  });
}

function constantProblem(name, value, text, changes) {
  const kept = keeps(value, text);
  if (kept !== null) return `keeps the ${kept} ${name} between calls${KEEP}`;
  const computed = computes(value, text);
  if (computed !== null) return computed.replace('NAME', name);
  return changes.has(name) ? `keeps ${name}, which line ${changes.get(name)} changes, between calls${KEEP}` : null;
}

function statement(node) {
  return node.type === 'export_statement' ? (fieldOf(node, 'declaration') ?? node) : node;
}

export async function check({ files: [file] }) {
  if (PROGRAMS.includes(file.type)) return [];
  const root = await rootOf(file);
  if (root === null) return [];
  const changes = changesOf(root, file.text);
  return root.children.map(statement).flatMap((node) => {
    if (CLASSES.has(node.type)) return ofClass(node, file.text);
    if (node.type === 'lexical_declaration' || node.type === 'variable_declaration') return ofVariables(node, file.text, changes);
    return DECLARES.has(node.type) ? [] : [{ line: node.line, message: RUNS }];
  });
}
