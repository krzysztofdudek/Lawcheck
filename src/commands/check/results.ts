import { walk } from '../../core/law/law.js';
import type { Law, TypeDef } from '../../core/law/law.js';
import type { TypedFile } from '../../core/law/typing.js';
import type { FindingCode } from '../../core/report/codes.js';
import type { ResultLine } from '../../core/report/shapes.js';
import type { Front } from './front.js';

// The missing and the too large review count for their rule, so every other finding code has a line of its own.
export type OwnCode = Exclude<FindingCode, 'not-reviewed' | 'too-large-to-review'>;

const NO_TYPE_LISTS = 'no type lists it';
const NO_FILE_HAS = 'no file has such a type';

interface Looked {
  law: Law;
  run: TypedFile[];
}

function everyType(law: Law): TypeDef[] {
  const types: TypeDef[] = [];
  walk(law.types, (type) => types.push(type));
  return types;
}

function mayUseSkip({ law, run }: Looked): string | null {
  if (everyType(law).every((type) => type.mayUse === null)) return 'no type has may_use';
  const isHeld = ({ type }: TypedFile) => {
    for (let at: TypeDef | null = type; at !== null; at = at.parent) if (at.mayUse !== null) return true;
    return false;
  };
  return run.some(isHeld) ? null : NO_FILE_HAS;
}

// Why each of Lawcheck's own codes judged no file, in the order of its lines.
const OWN: Record<OwnCode, (looked: Looked) => string | null> = {
  'forbidden-use': mayUseSkip,
  'untyped-file': ({ law }) => (law.required.patterns.length === 0 ? 'the law has no required' : null),
  'uses-not-read': mayUseSkip,
  'waiver-unknown-rule': () => null,
  'waiver-without-reason': () => null,
  'waiver-unused': () => null,
};

function ruleSkip({ law, run }: Looked, id: string): string | null {
  if (law.rules.get(id)?.scope === 'project' || run.some((file) => file.rules.includes(id))) return null;
  return everyType(law).some((type) => type.rules.includes(id)) ? NO_FILE_HAS : NO_TYPE_LISTS;
}

export function resultsOfLaw({ law }: Pick<Front, 'law'>, run: TypedFile[]): ResultLine[] {
  const looked = { law, run };
  const ofRules = [...law.rules.values()].map(({ id, status }) => ({ name: id, advisory: status === 'advisory', skip: ruleSkip(looked, id) }));
  const own = Object.entries(OWN).map(([name, skip]) => ({ name, advisory: false, skip: skip(looked) }));
  return [...ofRules, ...own];
}
