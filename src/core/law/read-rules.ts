import type { YAMLMap } from 'yaml';
import { isCode } from '../report/codes.js';
import { ID, RULE_KEYS } from './keys.js';
import type { Field, LawNodes } from './law-nodes.js';
import type { Rule } from './law.js';

const LONGEST_WHY = 200;

function readStatus(nodes: LawNodes, field: Field, rule: Rule): void {
  const text = nodes.string(field.value, field.line, `'status' of rule '${rule.id}'`);
  if (text === 'enforced' || text === 'advisory') rule.status = text;
  else if (text !== null) nodes.unknownValue(field.line, `'status' of rule '${rule.id}' is '${text}'; it takes 'enforced' or 'advisory'`, text);
}

function readScope(nodes: LawNodes, field: Field, rule: Rule): void {
  const text = nodes.string(field.value, field.line, `'scope' of rule '${rule.id}'`);
  rule.scopeLine = field.line;
  if (text === 'files' || text === 'project') rule.scope = text;
  else if (text !== null) nodes.unknownValue(field.line, `'scope' of rule '${rule.id}' is '${text}'; it takes 'files' or 'project'`, text);
}

function readWhy(nodes: LawNodes, field: Field, rule: Rule): void {
  const why = nodes.line(field.value, field.line, `'why' of rule '${rule.id}'`);
  if (why === null) return;
  rule.why = why;
  if ([...why].length > LONGEST_WHY) nodes.problem(field.line, `'why' of rule '${rule.id}' is longer than ${LONGEST_WHY} characters`);
}

function readField(nodes: LawNodes, field: Field, rule: Rule): void {
  const { key, line, value } = field;
  if (key === 'why') readWhy(nodes, field, rule);
  else if (key === 'status') readStatus(nodes, field, rule);
  else if (key === 'scope') readScope(nodes, field, rule);
  else if (key === 'context') {
    rule.contextLine = line;
    rule.context = nodes.paths(value, line, `'context' of rule '${rule.id}'`);
  } else if (key === 'companion') {
    const path = nodes.string(value, line, `'companion' of rule '${rule.id}'`);
    if (path !== null) rule.companion = { path, line };
  } else if (key === 'reviewer') {
    const name = nodes.string(value, line, `'reviewer' of rule '${rule.id}'`);
    if (name !== null) rule.reviewer = { name, line };
  } else {
    nodes.unknown(field, RULE_KEYS, `in rule '${rule.id}'`);
  }
}

export function readRules(nodes: LawNodes, map: YAMLMap): Map<string, Rule> {
  const rules = new Map<string, Rule>();
  for (const pair of map.items) {
    const { key: id, line, value } = nodes.field(pair);
    if (!ID.test(id)) nodes.problem(line, `the rule id '${id}' is not kebab-case`);
    else if (isCode(id)) nodes.problem(line, `the rule id '${id}' is a code of Lawcheck`);
    if (!nodes.mapping(value, line, `rule '${id}'`)) continue;
    const unset = { scopeLine: null, context: null, contextLine: null, companion: null, reviewer: null };
    const rule: Rule = { id, why: '', status: 'enforced', scope: 'files', line, ...unset };
    let sawWhy = false;
    for (const item of value.items) {
      const field = nodes.field(item);
      if (field.key === 'why') sawWhy = true;
      readField(nodes, field, rule);
    }
    if (!sawWhy) nodes.problem(line, `rule '${id}' has no 'why'`);
    rules.set(id, rule);
  }
  return rules;
}
