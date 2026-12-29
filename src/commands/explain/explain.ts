import { patternFor } from '../../core/law/law.js';
import type { Law } from '../../core/law/law.js';
import { walkPath } from '../../core/law/typing.js';
import { usage } from '../../core/report/errors.js';
import { WRITTEN } from '../../core/report/paths.js';
import type { RuleFile } from '../../core/rule-answers/shapes.js';
import { decode, isBinary, splitLines } from '../../core/text/lines.js';
import { nearPart } from '../../core/text/near.js';
import { waivable, waiversIn } from '../../core/waivers/waivers.js';
import { fileJson, fileText } from '../../output/explain-file.js';
import type { FileAnswer, Review } from '../../output/explain-file.js';
import { folderJson, folderText, ruleJson, ruleText, typeJson, typeText } from '../../output/explain-law.js';
import { treeJson, treeText } from '../../output/explain-tree.js';
import { listedJson, listedText } from '../../output/explain-uses.js';
import { textFlag } from '../../steps/opening/args.js';
import type { Arguments } from '../../steps/opening/args.js';
import { isBehindLink, kindOfNamed, namedPath, otherRepositoryReason } from '../../steps/opening/named-path.js';
import { openLaw } from '../../steps/opening/open-law.js';
import type { Opened } from '../../steps/opening/open-law.js';
import type { RunTools } from '../../steps/opening/run-tools.js';
import type { RunningTools } from '../../steps/running/running-tools.js';
import { bytesOf } from '../../steps/opening/work-files.js';
import type { Answer, CommandContext } from '../../steps/running/command.js';
import { recordedPasses } from '../../steps/running/review-passes.js';
import { reviewOf } from '../../steps/running/portion/review-state.js';
import { stopped } from '../../steps/running/stopped.js';
import { absentAnswer } from './absent.js';
import { companionsFor } from './companions.js';
import { folderAnswer, ruleAnswer, typeAnswer } from './law.js';
import { treeAnswer } from './tree.js';
import { usesAnswer } from './uses.js';
import { matchedBy, ruleItems, usesOfType } from './typed.js';
import { BEHIND, idList, ignoredReason, underRequired, untypedAnswer } from './untyped.js';
import { present } from '../../core/text/present.js';

interface Asked {
  path: string | null;
  type: string | null;
  rule: string | null;
  tree: boolean;
  uses: boolean;
}

export async function explain(args: Arguments, context: CommandContext): Promise<Answer> {
  return stopped(async () => {
    const asked = askedOf(args);
    const { json, tools: { hide } } = context;
    if (asked.uses) {
      const found = await usesAnswer(context, present(asked.path));
      return { code: 0, stdout: json ? listedJson(found) : listedText(found, hide) };
    }
    if (!asked.tree) return { code: 0, stdout: await lawPart(asked, context) };
    const answer = await treeAnswer(context, present(asked.path));
    return { code: 0, stdout: json ? treeJson(answer) : treeText(answer, hide) };
  });
}

function askedOf(args: Arguments): Asked {
  const type = textFlag(args, '--type');
  const rule = textFlag(args, '--rule');
  const given = args.words.length + (type === null ? 0 : 1) + (rule === null ? 0 : 1);
  const tree = args.flags.has('--tree');
  if (tree && (args.words.length !== 1 || given !== 1)) throw usage('explain --tree takes the path of one file');
  const uses = args.flags.has('--uses');
  if (uses && tree) throw usage('explain takes --uses or --tree, not both');
  if (uses && (args.words.length !== 1 || given !== 1)) throw usage('explain --uses takes the path of one file');
  if (given !== 1) throw usage('explain takes exactly one of a path, --type <id> and --rule <id>');
  return { path: args.words[0] ?? null, type, rule, tree, uses };
}

function requireNamed({ type, rule }: Asked, law: Law): void {
  if (type !== null && !law.byId.has(type)) throw usage(`the law has no type '${type}'${nearPart(type, [...law.byId.keys()])}`);
  if (rule !== null && !law.rules.has(rule)) throw usage(`the law has no rule '${rule}'${nearPart(rule, [...law.rules.keys()])}`);
}

async function lawPart(asked: Asked, context: CommandContext): Promise<string> {
  const { cwd, json, tools } = context;
  const { hide } = tools;
  const opened = openLaw(tools, { cwd, named: (law) => requireNamed(asked, law) });
  if (asked.type !== null) {
    const answer = typeAnswer(tools, opened, asked.type);
    return json ? typeJson(answer) : typeText(answer, hide);
  }
  if (asked.rule !== null) {
    const answer = await ruleAnswer(tools, opened, asked.rule);
    return json ? ruleJson(answer) : ruleText(answer);
  }
  return placePart(context, opened, present(asked.path));
}

async function placePart({ cwd, json, tools }: CommandContext, opened: Opened, word: string): Promise<string> {
  const { hide } = tools;
  const { root, listed } = opened;
  const path = namedPath({ tools, root, cwd, listed, word });
  const kind = path === '.' ? 'folder' : kindOfNamed(tools.disk, root, path, word);
  if (kind === 'folder') {
    const answer = folderAnswer(tools, opened, path);
    return json ? folderJson(answer) : folderText(answer, hide);
  }
  const answer = kind === null ? absentAnswer(tools, opened, path) : await presentAnswer(tools, opened, path, kind);
  return json ? fileJson(answer) : fileText(answer, hide);
}

function unseenReason({ git, disk }: RunTools, { root, law, listed }: Opened, path: string, kind: 'file' | 'link' | 'other'): string | null {
  if (kind === 'other') return 'it is no regular file, which has no type';
  if (isBehindLink(disk, root, path)) return BEHIND;
  const reason = otherRepositoryReason(git, root, path, listed);
  if (reason !== null) return reason;
  if (!listed.has(path)) return 'git ignores it, so Lawcheck never sees it';
  if (kind === 'link') return 'it is a symbolic link, which has no type';
  if (WRITTEN.has(path)) return 'Lawcheck writes this file, and it has no type';
  return ignoredReason(law, path);
}

async function presentAnswer(tools: RunningTools, ctx: Opened, path: string, kind: 'file' | 'link' | 'other'): Promise<FileAnswer> {
  const unseen = unseenReason(tools, ctx, path, kind);
  if (unseen !== null) return untypedAnswer(path, true, unseen);
  if (!ctx.law.types.some((type) => type.matches(path))) {
    if (patternFor(ctx.law.required, path) !== null && isBinary(bytesOf(ctx.read, path))) return untypedAnswer(path, true, 'it is binary, so no rule judges it');
    return underRequired(ctx, untypedAnswer(path, true, "no type's paths match it, so no rule judges it"));
  }
  tools.record.step(`typing ${path}`);
  const bytes = bytesOf(ctx.read, path);
  if (isBinary(bytes)) return untypedAnswer(path, true, 'it is binary, which has no type');
  const text = decode(bytes);
  const { chain, stop, byPath } = walkPath(ctx.law.types, path, text);
  if (stop.length > 1) {
    const types = idList(stop.map((t) => t.id));
    return untypedAnswer(path, true, `it matches ${types} at one level (type-overlap); check stops with exit 2 until a ! pattern in one of them leaves it out`);
  }
  const type = chain[chain.length - 1];
  if (type === undefined) {
    const none = `it matches the paths of ${idList(byPath.map((t) => t.id))} but not their content, so no rule judges it`;
    return underRequired(ctx, untypedAnswer(path, true, none));
  }
  const file: RuleFile = { path, type, text, lines: splitLines(text) };
  const { waivers } = waiversIn(file, waivable(ctx.law));
  const companions = await companionsFor(tools, ctx, [...new Set(chain.flatMap((t) => t.rules))], [file]);
  const passes = recordedPasses(tools, ctx);
  const run = { ...ctx, reviewers: ctx.kinds.reviewers, companions };
  const review = (rule: string): Review => reviewOf(run, { path, text, waivers }, rule).state(passes).state;
  return {
    path,
    exists: true,
    type,
    chain,
    none: null,
    matched: matchedBy(chain, path),
    notMatched: byPath.map((t) => ({ type: t.id, content: present(t.expression) })),
    then: null,
    uses: usesOfType(tools.readers, ctx, type, { path, text }),
    rules: ruleItems(ctx, chain, review),
    waivers: waivers.map(({ line, rule, reason }) => ({ line, rule, reason })),
  };
}
