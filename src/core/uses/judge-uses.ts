import type { TypeDef } from '../law/law.js';
import { allows, listInForce } from '../law/may-use.js';
import type { InForce } from '../law/may-use.js';
import type { Unresolved } from '../report/shapes.js';
import type { Use } from './use.js';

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
