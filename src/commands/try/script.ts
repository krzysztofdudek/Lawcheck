import type { ProjectFound } from '../../core/judgement/judge.js';
import { NO_FILE } from '../../core/rule-answers/shapes.js';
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

interface Trying extends Pick<TriedFinding, 'severity' | 'scope'> {
  id: string;
  waivers: Waiver[];
}

function runOf(file: string | null, all: RawFinding[], { id, waivers, severity, scope }: Trying): TriedRun {
  const left = all.filter(({ line }) => line === undefined || !waive(waivers, id, line));
  const findings = left.map(({ line, message, amount }) => {
    const shown = { message: withAmount(message, amount), amount: amount ?? null, severity, scope };
    return line === undefined ? shown : { line, ...shown };
  });
  return { file, attempt: 1, verdict: null, findings, waived: all.length - left.length, answer: null, prompt_chars: null };
}

export function scriptRuns({ id, files, waiversOf, severity }: ScriptTried, found: RawFinding[]): TriedRun[] {
  const lists = byFile(found);
  return files.map(({ path }) => runOf(path, lists.get(path) ?? [], { id, waivers: present(waiversOf.get(path)), severity, scope: 'file' }));
}

// Of a hundred thousand files only those with a finding, or with one that a waiver dropped, are worth a run. What names no file comes first, in a run of its own.
export function projectRuns(id: string, { raw, waiversOf }: ProjectFound, severity: TriedFinding['severity']): TriedRun[] {
  return [...byFile(raw)].map(([path, all]) => {
    const waivers = waiversOf.get(path) ?? [];
    return runOf(path === NO_FILE ? null : path, all, { id, waivers, severity, scope: 'project' });
  });
}
