import { takesWaivers } from '../law/law.js';
import type { Law, TypeDef } from '../law/law.js';
import { present } from '../text/present.js';

// Written in two parts, since Lawcheck reads the whole word on a line of its own code as a waiver.
export const MARKER = ['lawcheck', 'waive'].join('-');

export interface Waiver {
  line: number;
  rule: string;
  reason: string;
  covers: number | null;
  waived: number;
}

export interface WaiverProblem {
  code: 'waiver-unknown-rule' | 'waiver-without-reason';
  line: number;
  message: string;
}

export interface WaiversRead {
  waivers: Waiver[];
  problems: WaiverProblem[];
}

interface Marked {
  index: number;
  alone: boolean;
}

function marked(text: string): Marked | null {
  const index = text.indexOf(MARKER);
  if (index < 0) return null;
  return { index, alone: !/[\p{L}\p{N}]/u.test(text.slice(0, index)) };
}

function withoutClosing(rest: string): string {
  const text = rest.trimEnd();
  for (const closing of ['*/', '-->']) if (text.endsWith(closing)) return text.slice(0, -closing.length);
  return text;
}

// The line each marker covers. One pass from the end, since a file can hold a marker on every line.
function covered(marks: (Marked | null)[]): (number | null)[] {
  const lines: (number | null)[] = new Array(marks.length);
  let next: number | null = null;
  for (let index = marks.length - 1; index >= 0; index--) {
    if (marks[index]?.alone !== true) next = index + 1;
    lines[index] = next;
  }
  return lines;
}

export function parseWaivers(lines: string[], rules: Set<string>): WaiversRead {
  const marks = lines.map(marked);
  const covers = covered(marks);
  const waivers: Waiver[] = [];
  const problems: WaiverProblem[] = [];
  marks.forEach((mark, index) => {
    if (mark === null) return;
    const line = index + 1;
    const after = present(lines[index]).slice(mark.index + MARKER.length);
    const id = after.match(/^\s+(\S+)/u);
    if (id === null) {
      const runOn = after.match(/^\S+/u);
      const message = runOn ? `the marker runs on into '${MARKER}${runOn[0]}' instead of naming a rule` : 'no rule id follows the marker';
      problems.push({ code: 'waiver-unknown-rule', line, message });
      return;
    }
    const rule = present(id[1]);
    if (!rules.has(rule)) {
      problems.push({ code: 'waiver-unknown-rule', line, message: `the waiver names '${rule}', which is no rule of the law` });
      return;
    }
    const rest = withoutClosing(after.slice(id[0].length));
    const dashes = rest.match(/^\s+--/u);
    const reason = dashes === null ? '' : rest.slice(dashes[0].length).trim();
    if (/^[\s\p{Cf}]*$/u.test(reason)) {
      problems.push({ code: 'waiver-without-reason', line, message: `the waiver of '${rule}' gives no reason after --` });
      return;
    }
    waivers.push({ line, rule, reason, covers: covers[index] ?? null, waived: 0 });
  });
  return { waivers, problems };
}

export function waivable(law: Law): Set<string> {
  return new Set([...law.rules.keys(), 'forbidden-use']);
}

export function waiversIn(file: { type: TypeDef | null; lines: string[] }, rules: Set<string>): WaiversRead {
  return takesWaivers(file.type) ? parseWaivers(file.lines, rules) : { waivers: [], problems: [] };
}

export function waivedLines(waivers: Waiver[], rule: string): number[] {
  return [...new Set(waivers.filter((w) => w.rule === rule && w.covers !== null).map((w) => present(w.covers)))].sort((a, b) => a - b);
}

// The waivers of a file stand in the order of their lines, and so do the lines they cover, with those that cover none at the end.
function afterLine(waivers: Waiver[], line: number): number {
  let low = 0;
  let high = waivers.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((waivers[middle]?.covers ?? Infinity) <= line) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The waiver on the line itself drops a finding before one above it does, and of those above the nearest.
export function waive(waivers: Waiver[], rule: string, line: number): boolean {
  for (let at = afterLine(waivers, line) - 1; at >= 0; at--) {
    const waiver = present(waivers[at]);
    if (waiver.covers !== line) return false;
    if (waiver.rule !== rule) continue;
    waiver.waived++;
    return true;
  }
  return false;
}

function grouped(waivers: Waiver[], key: (waiver: Waiver) => string): Map<string, Waiver[]> {
  const groups = new Map<string, Waiver[]>();
  for (const waiver of waivers) {
    const group = groups.get(key(waiver));
    if (group === undefined) groups.set(key(waiver), [waiver]);
    else group.push(waiver);
  }
  return groups;
}

export function addedWaivers(now: Waiver[], nowLines: string[], before: Waiver[], beforeLines: string[]): Set<Waiver> {
  const key = (waiver: Waiver) => `${waiver.rule}\u0000${waiver.reason}`;
  const held = grouped(before, key);
  const groups = grouped(now, key);
  const added = new Set<Waiver>();
  for (const [at, group] of groups) {
    const same = held.get(at) ?? [];
    const extra = group.length - same.length;
    if (extra <= 0) continue;
    const left = new Map<string, number>();
    for (const waiver of same) {
      const text = present(beforeLines[waiver.line - 1]).trim();
      left.set(text, (left.get(text) ?? 0) + 1);
    }
    const fresh = group.filter((waiver) => {
      const text = present(nowLines[waiver.line - 1]).trim();
      const count = left.get(text) ?? 0;
      left.set(text, count - 1);
      return count <= 0;
    });
    for (const waiver of fresh.slice(-extra)) added.add(waiver);
  }
  return added;
}
