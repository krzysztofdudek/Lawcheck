import { patternFor } from '../../core/law/law.js';
import type { Law, TypeDef } from '../../core/law/law.js';
import type { FileAnswer } from '../../output/explain-file.js';
import type { Opened } from '../../steps/opening/open-law.js';

export const BEHIND = 'it lies behind a symbolic link, which has no type';

// none says why no type takes the path; then says what the type of a file not yet there depends on.
export function untypedAnswer(path: string, exists: boolean, none: string | null, then: string | null = null): FileAnswer {
  return { path, exists, type: null, chain: [], none, matched: [], notMatched: [], then, uses: null, rules: [], waivers: [] };
}

export function ignoredReason(law: Law, path: string): string | null {
  const pattern = patternFor(law.ignored, path);
  return pattern === null ? null : `it lies under ignored (${pattern}), which the law leaves out`;
}

// A file that no type takes, under required, is a finding of check, so the answer says so.
export function underRequired({ law }: Opened, answer: FileAnswer): FileAnswer {
  const pattern = patternFor(law.required, answer.path);
  if (pattern === null) return answer;
  const part = `it lies under required (${pattern}), so check reports it as untyped-file`;
  if (answer.none !== null) return { ...answer, none: `${answer.none}; ${part}` };
  return { ...answer, then: `${answer.then}; with no type, ${part}` };
}

export function idList(ids: string[]): string {
  return ids.length <= 1 ? (ids[0] ?? '') : `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`;
}

export function alternatives(hits: TypeDef[], deepest: TypeDef | null): { then: string; overlap: boolean } {
  const plain = hits.filter((type) => type.content === null);
  const withContent = hits.filter((type) => type.content !== null);
  if (plain.length >= 2) return { then: `any file here matches ${idList(plain.map((t) => t.id))} at one level (type-overlap)`, overlap: true };
  if (plain.length === 1) {
    const only = plain[0]!.id;
    const parts = withContent.map((t) => `a type-overlap of ${only} and ${t.id} if its text matches "${t.expression}"`);
    return { then: `${parts.join('; ')}; otherwise ${only}`, overlap: false };
  }
  const parts = withContent.map((t) => `${t.id} if its text matches "${t.expression}"`);
  return { then: `${parts.join('; ')}; otherwise ${deepest?.id ?? 'none'}`, overlap: false };
}
