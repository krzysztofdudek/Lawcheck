import { walkPath } from '../../core/law/typing.js';
import type { FileAnswer } from '../../output/explain-file.js';
import { isBehindLink, isIgnoredByGit, otherRepositoryReason } from '../../steps/opening/named-path.js';
import type { Opened } from '../../steps/opening/open-law.js';
import type { RunTools } from '../../steps/opening/run-tools.js';
import { matchedBy, ruleItems, usesOfType } from './typed.js';
import { alternatives, BEHIND, ignoredReason, underRequired, untypedAnswer } from './untyped.js';

function outsideReason({ git }: RunTools, { root, law, listed }: Opened, path: string): string | null {
  if (isBehindLink(root, path)) return BEHIND;
  const reason = otherRepositoryReason(root, path, listed);
  if (reason !== null) return reason;
  if (isIgnoredByGit(git, root, path)) return 'git ignores this path, so Lawcheck would never see it';
  return ignoredReason(law, path);
}

// The type a file would get at a path where none is yet.
export function absentAnswer(tools: RunTools, opened: Opened, path: string): FileAnswer {
  const outside = outsideReason(tools, opened, path);
  if (outside !== null) return untypedAnswer(path, false, outside);
  const { chain, stop } = walkPath(opened.law.types, path);
  const deepest = chain[chain.length - 1] ?? null;
  if (deepest === null) {
    if (stop.length === 0) return underRequired(opened, untypedAnswer(path, false, "no type's paths match it, so no rule judges it"));
    const { then, overlap } = alternatives(stop, null);
    return overlap ? untypedAnswer(path, false, then) : underRequired(opened, untypedAnswer(path, false, null, then));
  }
  return {
    path,
    exists: false,
    type: deepest,
    chain,
    none: null,
    matched: matchedBy(chain, path),
    notMatched: [],
    then: stop.length === 0 ? null : alternatives(stop, deepest).then,
    uses: usesOfType(opened, deepest, path, ''),
    rules: ruleItems(opened, chain, null),
    waivers: [],
  };
}
