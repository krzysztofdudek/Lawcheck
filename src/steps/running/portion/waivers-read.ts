import type { Law } from '../../../core/law/law.js';
import type { TypedFile } from '../../../core/law/typing.js';
import type { FindingBudget } from '../../../core/rule-answers/budget.js';
import { decode, isBinary, splitLines } from '../../../core/text/lines.js';
import { addedWaivers, parseWaivers, waivable, waiversIn } from '../../../core/waivers/waivers.js';
import type { Waiver, WaiversRead } from '../../../core/waivers/waivers.js';
import { spendAt } from './spending.js';
import { present } from '../../../core/text/present.js';

export type WaiversOf = Map<string, WaiversRead>;

type BlobsAt = (paths: string[]) => Map<string, Buffer | null>;

export function readWaivers(law: Law, run: TypedFile[], budget: FindingBudget): WaiversOf {
  const ids = waivable(law);
  const waiversOf: WaiversOf = new Map();
  for (const file of run) {
    const { problems, waivers } = waiversIn(file, ids);
    waiversOf.set(file.path, { problems, waivers });
    spendAt(budget, file.path, [...problems.map(({ message }) => message), ...waivers.map(({ reason }) => reason)]);
  }
  return waiversOf;
}

// A waiver is read only in a file whose type takes waivers, so a marker in a file no type takes, or one under ignored, waives nothing and is not named; the law-change note names the pattern that put the file there.
export function waiversOfChange(law: Law, changed: TypedFile[], waiversOf: WaiversOf, atBase: BlobsAt): Set<Waiver> {
  const ids = waivable(law);
  const waived = changed.filter(({ path }) => present(waiversOf.get(path)).waivers.length > 0);
  const before = atBase(waived.map(({ path }) => path));
  const added = new Set<Waiver>();
  for (const { path, lines: now } of waived) {
    const bytes = before.get(path) ?? null;
    const lines = bytes === null || isBinary(bytes) ? [] : splitLines(decode(bytes));
    const here = present(waiversOf.get(path)).waivers;
    for (const waiver of addedWaivers(here, now, parseWaivers(lines, ids).waivers, lines)) added.add(waiver);
  }
  return added;
}
