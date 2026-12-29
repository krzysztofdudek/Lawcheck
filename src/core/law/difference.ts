import { named } from '../text/escapes.js';
import { takesWaivers } from './law.js';
import type { Law, Rule, TypeDef } from './law.js';
import { allows, listInForce } from './may-use.js';
import { present } from '../text/present.js';

export const LINE_ITEMS = 5;

const TOP = 'the top of types';

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function ofKeys(kind: 'type' | 'rule', before: Map<string, unknown>, after: Map<string, unknown>): string[] {
  const missing = (ids: Map<string, unknown>, from: Map<string, unknown>) => [...ids.keys()].sort().filter((id) => !from.has(id));
  return [...missing(before, after).map((id) => `removes the ${kind} ${id}`), ...missing(after, before).map((id) => `adds the ${kind} ${id}`)];
}

function ofStatus(old: Rule | undefined, now: Rule): string[] {
  if (old !== undefined && old.status !== now.status) return [`makes the rule ${now.id} ${now.status}`];
  return [];
}

function ofRule(old: Rule | undefined, now: Rule): string[] {
  if (old === undefined) return [];
  const items: string[] = [];
  if (old.scope !== now.scope) items.push(`makes the rule ${now.id} judge ${now.scope === 'project' ? 'the whole project' : 'the files of its types'}`);
  if (old.why !== now.why) items.push(`changes the why of the rule ${now.id}`);
  if (!same(old.context?.map((c) => c.path), now.context?.map((c) => c.path))) items.push(`changes the context of the rule ${now.id}`);
  if (old.companion?.path !== now.companion?.path) items.push(`changes the companion of the rule ${now.id}`);
  if (old.reviewer?.name !== now.reviewer?.name) {
    const to = now.reviewer === null ? 'the default reviewer' : `the reviewer ${now.reviewer.name}`;
    items.push(`gives the rule ${now.id} to ${to}`);
  }
  return items;
}

function bound(type: TypeDef): Set<string> {
  const rules = new Set<string>();
  for (let at: TypeDef | null = type; at !== null; at = at.parent) for (const rule of at.rules) rules.add(rule);
  return rules;
}

function gained(type: TypeDef, other: TypeDef): string[] {
  const had = bound(other);
  return [...bound(type)].filter((rule) => !had.has(rule));
}

// A rule is told at the highest type that gained or lost it: a type below says nothing that its parent already says.
function ofRulesOn(now: TypeDef, before: Law, after: Law): string[] {
  const change = (type: TypeDef, lost: boolean): string[] => {
    const old = before.byId.get(type.id);
    if (old === undefined) return [];
    return lost ? gained(old, type).filter((rule) => after.rules.has(rule)) : gained(type, old).filter((rule) => before.rules.has(rule));
  };
  const told = (lost: boolean) => {
    const above = now.parent === null ? [] : change(now.parent, lost);
    return change(now, lost).filter((rule) => !above.includes(rule));
  };
  return [
    ...told(true).map((rule) => `takes the rule ${rule} off the type ${now.id}`),
    ...told(false).map((rule) => `puts the rule ${rule} on the type ${now.id}`),
  ];
}

function ofType(old: TypeDef | undefined, now: TypeDef, before: Law, after: Law): string[] {
  if (old === undefined) return [];
  const { id } = now;
  const items: string[] = [];
  const from = old.parent?.id ?? TOP;
  const to = now.parent?.id ?? TOP;
  if (from !== to) items.push(`moves the type ${id} from ${from} to ${to}`);
  items.push(...ofRulesOn(now, before, after));
  if (!same(old.paths, now.paths)) items.push(`changes the paths of the type ${id}`);
  if (old.content?.source !== now.content?.source) items.push(`changes the content of the type ${id}`);
  if (!same(old.mayUse, now.mayUse)) items.push(widened(old, now, before.byId, after.byId) ?? `changes may_use of the type ${id}`);
  if (old.language !== now.language) items.push(`changes the language of the type ${id}`);
  if (old.about !== now.about) items.push(`changes the about of the type ${id}`);
  if (old.waivers !== now.waivers) items.push(!takesWaivers(old) && takesWaivers(now) ? `reads waivers in the type ${id}` : `changes the waivers of the type ${id}`);
  return items;
}

export function lawDifference(before: Law, after: Law): string[] {
  const rules = [...after.rules.keys()].sort().map((id) => ({ old: before.rules.get(id), now: present(after.rules.get(id)) }));
  const types = [...after.byId.keys()].sort().map((id) => ({ old: before.byId.get(id), now: present(after.byId.get(id)) }));
  return [
    ...ofFolders('required', before.required.patterns, after.required.patterns),
    ...ofFolders('ignored', before.ignored.patterns, after.ignored.patterns),
    ...ofFolders('data', before.data ?? [], after.data ?? []),
    ...ofSigners(before.signers ?? new Map(), after.signers ?? new Map()),
    ...ofKeys('type', before.byId, after.byId),
    ...ofKeys('rule', before.rules, after.rules),
    ...rules.flatMap(({ old, now }) => ofStatus(old, now)),
    ...rules.flatMap(({ old, now }) => ofRule(old, now)),
    ...types.flatMap(({ old, now }) => ofType(old, now, before, after)),
  ];
}

// The lists in force are compared, so a type that drops its own list is read by the list it then takes from above. A type that the old list reached through a type above it, in either law, is not new: when it moved in the same change, its own item names the move.
function widened(old: TypeDef, now: TypeDef, before: Map<string, TypeDef>, after: Map<string, TypeDef>): string | null {
  const was = listInForce(old)?.list;
  const is = listInForce(now)?.list;
  if (was === undefined) return null;
  if (is === undefined) return `widens may_use of the type ${now.id} to any file`;
  const reached = (target: TypeDef | undefined) => target !== undefined && allows(was, target);
  const more = is.filter((id) => !reached(before.get(id)) && !reached(after.get(id)));
  return more.length > 0 ? `widens may_use of the type ${now.id} by ${more.join(', ')}` : null;
}

function ofSigners(before: Map<string, string>, after: Map<string, string>): string[] {
  const names = [...new Set([...before.keys(), ...after.keys()])].sort();
  return names.flatMap((name) => {
    const was = before.get(name);
    const is = after.get(name);
    if (was === undefined) return [`adds the signer ${name}`];
    if (is === undefined) return [`removes the signer ${name}`];
    return was === is ? [] : [`changes the key of the signer ${name}`];
  });
}

function ofFolders(key: string, before: string[], after: string[]): string[] {
  const added = after.filter((pattern) => !before.includes(pattern)).map((pattern) => `adds ${named(pattern)} to ${key}`);
  const taken = before.filter((pattern) => !after.includes(pattern)).map((pattern) => `takes ${named(pattern)} off ${key}`);
  const items = [...added, ...taken];
  return items.length === 0 && !same(before, after) ? [`changes ${key}`] : items;
}

const SAYS_LOOSENS = [
  /^(?:removes the (?:rule|type|signer) |widens may_use of the type |reads waivers in the type )/,
  /^(?:adds the signer |changes the key of the signer |makes the rule \S+ advisory$|takes the rule \S+ off the type )/,
  /^makes the rule \S+ judge the files of its types$/,
  /^(?:adds (?!!).* to ignored$|adds !.* to required$|takes (?!!).* off required$|takes !.* off ignored$)/,
];
const MAY_LOOSEN = [
  /^(?:changes the (?:paths|content|language) of the type |moves the type |(?:changes|removes) \.lawcheck\/(?:law\.yaml$|rules\/))/,
  /^gives the rule /,
];
// A type added under another may carry a may_use or waivers of its own, which its files take in place of the parent's.
const ADDED_TYPE = /^adds the type /;
const LOOSENS = [SAYS_LOOSENS, MAY_LOOSEN, [ADDED_TYPE]];

function rank(item: string): number {
  const at = LOOSENS.findIndex((patterns) => patterns.some((pattern) => pattern.test(item)));
  return at < 0 ? LOOSENS.length : at;
}

// The line shows five items, so past five they go in the order of LOOSENS. An item whose words name no direction may loosen the law, and it goes after those whose words do, so that it never pushes one of them into the count.
export function lawChangeLine(items: string[], lead = 'this change edits the law that judges it'): string {
  const ordered = items.length > LINE_ITEMS ? [...items].sort((a, b) => rank(a) - rank(b)) : items;
  const shown = ordered.slice(0, LINE_ITEMS).join('; ');
  const rest = items.length - LINE_ITEMS;
  return `note: ${lead}: ${shown}${rest > 0 ? `; and ${rest} more` : ''}`;
}
