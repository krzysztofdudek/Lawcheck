import { comparePaths } from '../text/order.js';
import type { Law, TypeDef } from './law.js';
import { allows, listInForce } from './may-use.js';
import type { TypedFile } from './typing.js';

export interface Looser {
  // Null for files that no type takes now.
  to: string | null;
  from: string;
  files: string[];
  // The rules the type of the base held and this one does not.
  lacks: string[];
  // What the files may use beyond the list of the type of the base: ids of types, or 'any' with no list.
  more: string[] | 'any';
}

export interface Typings {
  before: { law: Law; typed: TypedFile[] };
  after: { law: Law; typed: TypedFile[] };
  // The files that have no type now and about which the run already says so.
  told: (path: string) => boolean;
}

// The types the law of the base gave the files that a type or one below it holds now. Kept for each id, since many types share the ids of a list.
function heldOnce({ before, after }: Typings): (id: string) => (TypeDef | undefined)[] {
  const oldType = new Map(before.typed.map(({ path, type }) => [path, type]));
  const found = new Map<string, (TypeDef | undefined)[]>();
  return (id) => {
    let held = found.get(id);
    if (held === undefined) {
      held = [...new Set(after.typed.filter((file) => allows([id], file.type)).map(({ path }) => oldType.get(path)))];
      found.set(id, held);
    }
    return held;
  };
}

function wider(old: TypeDef, now: TypeDef, { before, after }: Typings, heldOf: ReturnType<typeof heldOnce>): string[] | 'any' {
  const was = listInForce(old)?.list;
  if (was === undefined) return [];
  const is = listInForce(now)?.list;
  if (is === undefined) return 'any';
  const reached = (target: TypeDef | undefined) => target !== undefined && allows(was, target);
  return is.filter((id) => {
    if (reached(before.law.byId.get(id)) || reached(after.law.byId.get(id))) return false;
    // A type split off a listed one holds files the old list already reached.
    const held = heldOf(id);
    return held.length === 0 || held.some((type) => !reached(type));
  });
}

// The files of one type of the base that no type takes now, and so keep none of its rules and no list.
function lostMoves({ before, after, told }: Typings): Looser[] {
  const typed = new Set(after.typed.map(({ path }) => path));
  const moves = new Map<string, Looser>();
  for (const { path, type, rules } of before.typed) {
    if (typed.has(path) || told(path)) continue;
    const lacks = rules.filter((rule) => after.law.rules.has(rule));
    const more = listInForce(type) === null ? [] : 'any';
    if (lacks.length === 0 && more.length === 0) continue;
    const move = moves.get(type.id) ?? { to: null, from: type.id, files: [], lacks, more };
    moves.set(type.id, move);
    move.files.push(path);
  }
  return [...moves.values()];
}

// The files that the law of the base gave one type and the law of the change gives another that keeps less of them.
export function looserMoves(typings: Typings): Looser[] {
  const { before, after } = typings;
  const oldOf = new Map(before.typed.map((file) => [file.path, file]));
  const heldOf = heldOnce(typings);
  const moves = new Map<string, Looser>();
  const judged = new Map<string, Pick<Looser, 'lacks' | 'more'>>();
  for (const { path, type, rules } of after.typed) {
    const old = oldOf.get(path);
    if (old === undefined || old.type.id === type.id) continue;
    const key = `${old.type.id}\0${type.id}`;
    let found = judged.get(key);
    if (found === undefined) {
      const lacks = old.rules.filter((rule) => !rules.includes(rule) && after.law.rules.has(rule));
      judged.set(key, (found = { lacks, more: wider(old.type, type, typings, heldOf) }));
    }
    if (found.lacks.length === 0 && found.more.length === 0) continue;
    const move = moves.get(key) ?? { to: type.id, from: old.type.id, files: [], ...found };
    moves.set(key, move);
    move.files.push(path);
  }
  const all = [...moves.values(), ...lostMoves(typings)];
  const sorted = all.map((move) => ({ ...move, files: move.files.sort(comparePaths) }));
  return sorted.sort((a, b) => comparePaths(a.to ?? '', b.to ?? '') || comparePaths(a.from, b.from));
}
