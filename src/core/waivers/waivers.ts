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

function coveredBy(marks: (Marked | null)[], index: number): number | null {
  if (!present(marks[index]).alone) return index + 1;
  for (let next = index + 1; next < marks.length; next++) if (!marks[next]?.alone) return next + 1;
  return null;
}

export function parseWaivers(lines: string[], rules: Set<string>): WaiversRead {
  const marks = lines.map(marked);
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
    waivers.push({ line, rule, reason, covers: coveredBy(marks, index), waived: 0 });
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

export function waive(waivers: Waiver[], rule: string, line: number): boolean {
  const own = waivers.find((w) => w.rule === rule && w.covers === line && w.line === line);
  const above = waivers
    .filter((w) => w.rule === rule && w.covers === line && w.line !== line)
    .sort((a, b) => b.line - a.line)[0];
  const waiver = own ?? above;
  if (waiver === undefined) return false;
  waiver.waived++;
  return true;
}

export function addedWaivers(now: Waiver[], nowLines: string[], before: Waiver[], beforeLines: string[]): Set<Waiver> {
  const key = (waiver: Waiver) => `${waiver.rule}\u0000${waiver.reason}`;
  const held = new Map<string, string[]>();
  for (const waiver of before) held.set(key(waiver), [...(held.get(key(waiver)) ?? []), present(beforeLines[waiver.line - 1]).trim()]);
  const groups = new Map<string, Waiver[]>();
  for (const waiver of now) groups.set(key(waiver), [...(groups.get(key(waiver)) ?? []), waiver]);
  const added = new Set<Waiver>();
  for (const [at, group] of groups) {
    const texts = [...(held.get(at) ?? [])];
    const extra = group.length - texts.length;
    if (extra <= 0) continue;
    const fresh = group.filter((waiver) => {
      const found = texts.indexOf(present(nowLines[waiver.line - 1]).trim());
      if (found < 0) return true;
      texts.splice(found, 1);
      return false;
    });
    for (const waiver of fresh.slice(-extra)) added.add(waiver);
  }
  return added;
}
