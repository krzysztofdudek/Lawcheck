import type { RawFinding, RuleFile } from '../../core/rule-answers/shapes.js';
import { withAmount } from '../../core/text/numbers.js';
import { waive } from '../../core/waivers/waivers.js';
import type { Waiver } from '../../core/waivers/waivers.js';
import type { TriedFinding, TriedRun } from '../../output/try.js';
import { present } from '../../core/text/present.js';

export interface ScriptTried {
  id: string;
  files: RuleFile[];
  waiversOf: Map<string, Waiver[]>;
  severity: TriedFinding['severity'];
}

function byFile(found: RawFinding[]): Map<string, RawFinding[]> {
  const lists = new Map<string, RawFinding[]>();
  for (const item of found) {
    const list = lists.get(item.file);
    if (list === undefined) lists.set(item.file, [item]);
    else list.push(item);
  }
  return lists;
}

export function scriptRuns({ id, files, waiversOf, severity }: ScriptTried, found: RawFinding[]): TriedRun[] {
  const lists = byFile(found);
  return files.map(({ path }) => {
    const all = lists.get(path) ?? [];
    const waivers = present(waiversOf.get(path));
    const left = all.filter(({ line }) => line === undefined || !waive(waivers, id, line));
    const findings = left.map(({ line, message, amount }) => {
      const shown = { message: withAmount(message, amount), amount: amount ?? null, severity };
      return line === undefined ? shown : { line, ...shown };
    });
    return { file: path, attempt: 1, verdict: null, findings, waived: all.length - left.length, answer: null, prompt_chars: null };
  });
}
