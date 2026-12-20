import { compilePattern } from '../../core/law/glob.js';
import type { TypeDef } from '../../core/law/law.js';
import { listInForce } from '../../core/law/may-use.js';
import { ruleKind } from '../../core/law/rule-files.js';
import type { FileAnswer, Matched, Review, RuleItem } from '../../output/explain-file.js';
import type { Opened } from '../../steps/opening/open-law.js';
import { languageRead } from '../../steps/running/uses.js';

export function chainOf(type: TypeDef): TypeDef[] {
  const chain: TypeDef[] = [];
  for (let at: TypeDef | null = type; at !== null; at = at.parent) chain.unshift(at);
  return chain;
}

function firstPlain(type: TypeDef, path: string): string {
  return type.paths.find((pattern) => !pattern.startsWith('!') && compilePattern(pattern).test(path)) ?? type.paths[0]!;
}

export function matchedBy(chain: TypeDef[], path: string): Matched[] {
  return chain.map((type) => ({ type: type.id, pattern: firstPlain(type, path), content: type.expression }));
}

// review says how a reviewer rule stands for one file, and is null in an answer about no file.
export function ruleItems({ law, kinds }: Opened, chain: TypeDef[], review: ((rule: string) => Review) | null): RuleItem[] {
  const fromOf = new Map<string, string>();
  for (const type of chain) for (const id of type.rules) if (!fromOf.has(id)) fromOf.set(id, type.id);
  return [...fromOf].map(([id, from]) => {
    const { status, why } = law.rules.get(id)!;
    const kind = ruleKind(kinds, id);
    return { id, kind, status, why, from, review: kind === 'reviewer' && review !== null ? review(id) : null };
  });
}

export function usesOfType({ files }: Opened, type: TypeDef, path: string, text: string): FileAnswer['uses'] {
  return listInForce(type) === null ? null : languageRead(files, path, text);
}
