import type { TypeDef } from '../law/law.js';
import { allows, listInForce } from '../law/may-use.js';
import type { InForce } from '../law/may-use.js';
import type { Unresolved } from '../report/shapes.js';
import { comparePaths } from '../text/order.js';
import type { Answer, Reason, Use } from './use.js';

export type Target = { kind: 'typed'; type: TypeDef } | { kind: 'untyped' } | { kind: 'binary' };

export type TargetOf = (file: string) => Target;

interface Judging {
  path: string;
  type: TypeDef;
  inForce: InForce;
  targetOf: TargetOf;
}

interface Candidate {
  file: string;
  target: Target;
}

function listPart({ type, inForce }: Judging): string {
  const list = `[${inForce.list.join(', ')}]`;
  return inForce.from === type ? `its may_use is ${list}` : `it takes may_use ${list} from ${inForce.from.id}`;
}

function forbiddenMessage(judging: Judging, { file, target }: Candidate): string {
  const used = target.kind === 'typed' ? `${target.type.id} (${file})` : `${file}, which has no type`;
  return `${judging.type.id} may not use ${used}; ${listPart(judging)}`;
}

const CANDIDATES_SHOWN = 3;

function ambiguousMessage(judging: Judging, what: string, candidates: Candidate[]): string {
  const named = candidates.map(({ file, target }) => `${file} (${target.kind === 'typed' ? target.type.id : 'no type'})`);
  const more = named.length - CANDIDATES_SHOWN;
  const first = more > 0 ? named.slice(0, CANDIDATES_SHOWN) : named.slice(0, -1);
  const shown = `${first.join(', ')} and ${more > 0 ? `${more} more` : named[named.length - 1]}`;
  return `${judging.type.id} may not use ${what}, which names one of ${shown}; ${listPart(judging)}`;
}

function permitted({ inForce }: Judging, target: Target): boolean {
  return target.kind === 'binary' || (target.kind === 'typed' && allows(inForce.list, target.type));
}

// Whichever candidate the use names, the list forbids it, so the finding rests on no guess.
function everyForbidden(judging: Judging, candidates: string[]): Candidate[] | null {
  const out: Candidate[] = [];
  for (const file of candidates) {
    if (file === judging.path) return null;
    const target = judging.targetOf(file);
    if (permitted(judging, target)) return null;
    out.push({ file, target });
  }
  return out.length === 0 ? null : out;
}

interface Breach {
  key: string;
  message: string;
}

function breachOf(judging: Judging, { line, answer }: Use): Breach | null {
  if (answer.kind === 'ambiguous') {
    const forbidden = everyForbidden(judging, answer.candidates);
    return forbidden === null ? null : { key: `${line}\0\0${answer.what}`, message: ambiguousMessage(judging, answer.what, forbidden) };
  }
  if (answer.kind !== 'file' || answer.file === judging.path) return null;
  const target = judging.targetOf(answer.file);
  if (permitted(judging, target)) return null;
  return { key: `${line}\0${answer.file}`, message: forbiddenMessage(judging, { file: answer.file, target }) };
}

export interface Forbidden {
  file: string;
  line: number;
  message: string;
}

export interface JudgedUses {
  forbidden: Forbidden[];
  unresolved: Omit<Unresolved, 'debt'>[];
}

export function judgeUses(path: string, type: TypeDef, uses: Use[], targetOf: TargetOf): JudgedUses {
  const inForce = listInForce(type);
  const out: JudgedUses = { forbidden: [], unresolved: [] };
  if (inForce === null) return out;
  const judging: Judging = { path, type, inForce, targetOf };
  const seen = new Set<string>();
  for (const use of uses) {
    const { line, answer } = use;
    if (answer.kind === 'ambiguous' || answer.kind === 'none') {
      const reason = answer.kind === 'none' ? answer.reason : null;
      out.unresolved.push({ file: path, line, what: answer.what, answer: answer.kind, reason, candidates: answer.candidates });
    }
    const breach = breachOf(judging, use);
    if (breach === null || seen.has(breach.key)) continue;
    seen.add(breach.key);
    out.forbidden.push({ file: path, line, message: breach.message });
  }
  return out;
}

export type Verdict = 'allowed' | 'forbidden' | 'unresolved';

export interface ListedUse {
  line: number;
  answer: Answer['kind'];
  what: string;
  // The file of the repository the use reaches, and its type.
  file: string | null;
  target: Target['kind'] | null;
  type: string | null;
  verdict: Verdict;
  reason: Reason | null;
  candidates: { file: string; type: string | null }[];
}

const typeOfTarget = (target: Target): string | null => (target.kind === 'typed' ? target.type.id : null);

function listedOne(judging: Judging | null, { line, answer, outsideName }: Use, targetOf: TargetOf): ListedUse {
  const base = { line, answer: answer.kind, file: null, target: null, type: null, reason: null, candidates: [] };
  if (answer.kind === 'outside') return { ...base, what: outsideName ?? '', verdict: 'allowed' };
  if (answer.kind === 'file') {
    const target = targetOf(answer.file);
    const verdict = judging === null || permitted(judging, target) ? 'allowed' : 'forbidden';
    return { ...base, what: answer.file, file: answer.file, target: target.kind, type: typeOfTarget(target), verdict };
  }
  const candidates = answer.candidates.map((file) => ({ file, type: typeOfTarget(targetOf(file)) }));
  if (answer.kind === 'ambiguous') {
    const forbidden = judging !== null && everyForbidden(judging, answer.candidates) !== null;
    return { ...base, what: answer.what, verdict: forbidden ? 'forbidden' : 'unresolved', candidates };
  }
  return { ...base, what: answer.what, verdict: 'unresolved', reason: answer.reason, candidates };
}

// Every use of a file with the verdict may_use gives it, for explain --uses. A file of no type has no list, so nothing forbids its uses. A use of the file by itself is no use of another.
export function listUses(path: string, type: TypeDef | null, uses: Use[], targetOf: TargetOf): ListedUse[] {
  const inForce = type === null ? null : listInForce(type);
  const judging: Judging | null = type === null || inForce === null ? null : { path, type, inForce, targetOf };
  const listed = new Map<string, ListedUse>();
  for (const use of uses) {
    if (use.answer.kind === 'file' && use.answer.file === path) continue;
    const one = listedOne(judging, use, targetOf);
    listed.set(`${one.line}\0${one.answer}\0${one.what}`, one);
  }
  return [...listed.values()].sort((a, b) => a.line - b.line || comparePaths(a.what, b.what));
}
