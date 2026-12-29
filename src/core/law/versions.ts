import type { Law, TypeDef, Unknown } from './law.js';

function numbers(version: string): number[] {
  return version.replace(/[-+].*$/, '').split('.').map(Number);
}

export function isNewer(version: string, than: string): boolean {
  const [a, b] = [numbers(version), numbers(than)];
  const at = a.findIndex((part, index) => part !== b[index]);
  return at >= 0 && (a[at] ?? 0) > (b[at] ?? 0);
}

// What an older Lawcheck cannot make sense of in a law written for a newer one. Empty when this one knows all the law holds, or the law is not newer.
export function newerThings(unknowns: Unknown[], written: string | null, running: string): Unknown[] {
  return written !== null && isNewer(written, running) ? unknowns : [];
}

// 0.1.0 matched a brace inside one segment, and refused these two in it.
const ACROSS_SEGMENTS = /\{[^{}]*(\/|\*\*)[^{}]*\}/;

function anyType(types: TypeDef[], holds: (type: TypeDef) => boolean): boolean {
  return types.some((type) => holds(type) || anyType(type.types, holds));
}

function acrossSegments({ required, ignored, types }: Law): boolean {
  const holds = (patterns: string[]) => patterns.some((pattern) => ACROSS_SEGMENTS.test(pattern));
  return holds(required.patterns) || holds(ignored.patterns) || anyType(types, (type) => holds(type.paths));
}

// Each thing a law may hold that a Lawcheck after 0.1.0 brought, with the first version that reads it.
const ADDED: { since: string; what: string; used: (law: Law) => boolean }[] = [
  { since: '0.3.0', what: "the key 'data'", used: (law) => law.data !== null },
  { since: '0.3.0', what: "the key 'reviewer'", used: (law) => [...law.rules.values()].some((rule) => rule.reviewer !== null) },
  { since: '0.2.0', what: "the key 'scope'", used: (law) => [...law.rules.values()].some((rule) => rule.scopeLine !== null) },
  { since: '0.2.0', what: "the key 'language'", used: (law) => anyType(law.types, (type) => type.language !== null) },
  { since: '0.2.0', what: "a '/' or a '**' inside a brace of a pattern", used: acrossSegments },
];

export interface Raise {
  to: string;
  uses: { what: string; since: string }[];
}

export function raiseOf(law: Law): Raise | null {
  const newer = ADDED.filter(({ since, used }) => isNewer(since, law.version) && used(law));
  const [first] = newer;
  return first === undefined ? null : { to: first.since, uses: newer.map(({ what, since }) => ({ what, since })) };
}
