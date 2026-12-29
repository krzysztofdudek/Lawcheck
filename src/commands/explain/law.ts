import { walk } from '../../core/law/law.js';
import { ruleKind } from '../../core/law/rule-files.js';
import { filesOfTypes } from '../../core/law/typing.js';
import type { TypedFile } from '../../core/law/typing.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import type { FolderAnswer, RuleAnswer, TypeAnswer } from '../../output/explain-law.js';
import { reviewerInForce } from '../../steps/opening/configured.js';
import type { Opened } from '../../steps/opening/open-law.js';
import type { RunTools } from '../../steps/opening/run-tools.js';
import { ruleView } from '../../steps/running/portion/script-view.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { typeAll } from '../../steps/opening/work-files.js';
import { eachReviewed, recordedPasses } from '../../steps/running/review-passes.js';
import { configOf, reviewOf } from '../../steps/running/portion/review-state.js';
import { chainOf, ruleItems } from './typed.js';
import { present } from '../../core/text/present.js';

export function folderAnswer(tools: RunTools, opened: Opened, path: string): FolderAnswer {
  const below = path === '.' ? opened.files : opened.files.filter((file) => file.startsWith(`${path}/`));
  const { typed } = typeAll(tools, { ...opened, files: below });
  const counts = new Map<string, number>();
  for (const file of typed) counts.set(file.type.id, (counts.get(file.type.id) ?? 0) + 1);
  const types: FolderAnswer['types'] = [];
  walk(opened.law.types, (type) => {
    const count = counts.get(type.id);
    if (count !== undefined) types.push({ type: type.id, files: count });
  });
  if (below.length > typed.length) types.push({ type: null, files: below.length - typed.length });
  return { path: path === '.' ? './' : `${path}/`, files: below.length, types };
}

export function typeAnswer(tools: RunTools, opened: Opened, id: string): TypeAnswer {
  const type = present(opened.law.byId.get(id));
  const { typed } = typeAll(tools, opened);
  const chain = chainOf(type);
  return { type, chain, rules: ruleItems(opened, chain, null), files: filesOfTypes(typed, opened.law).get(id) ?? [] };
}

async function reviewedCount(tools: RunningTools, opened: Opened, id: string, typed: TypedFile[]): Promise<number> {
  const passes = recordedPasses(tools, opened);
  const rules = waivable(opened.law);
  const reviewers = new Map([[id, present(opened.kinds.reviewers.get(id))]]);
  const files = typed.filter((file) => file.rules.includes(id));
  let count = 0;
  const view = ruleView(tools.readers, { ...opened, cacheWrites: false }, typed);
  await eachReviewed(tools, { view, reviewers, files }, (portion, companions) => {
    const run = { ...opened, reviewers, companions };
    count += portion.filter((file) => {
      const { path, text } = file;
      return passes.has(reviewOf(run, { path, text, waivers: waiversIn(file, rules).waivers }, id).pair);
    }).length;
  });
  return count;
}

export async function ruleAnswer(tools: RunningTools, opened: Opened, id: string): Promise<RuleAnswer> {
  const { law, kinds } = opened;
  const config = configOf(opened, id);
  const { name, provider, model, from = {} } = config;
  const kind = ruleKind(kinds, id);
  const { typed } = typeAll(tools, opened);
  const onTypes: string[] = [];
  walk(law.types, (type) => {
    if (type.rules.includes(id)) onTypes.push(type.id);
  });
  const bound = typed.filter((file) => file.rules.includes(id));
  return {
    rule: present(law.rules.get(id)),
    kind,
    onTypes,
    files: bound.map((file) => file.path),
    reviewed: kind === 'reviewer' ? await reviewedCount(tools, opened, id, typed) : null,
    reviewer: kind !== 'reviewer' || provider === null ? null : { ...(name === undefined ? {} : { name }), provider, model, from },
    judge: reviewerInForce(config),
  };
}
