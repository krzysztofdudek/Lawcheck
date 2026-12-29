import { languageOf, takesWaivers } from '../core/law/law.js';
import type { Rule, TypeDef } from '../core/law/law.js';
import { RULES_DIR } from '../core/report/paths.js';
import type { Hide } from '../core/review/masking.js';
import type { Sources } from '../core/settings/settings.js';
import { plural } from '../core/text/numbers.js';
import { mayUseJson, mayUseLine, ruleLines, typeTitle } from './explain-file.js';
import type { RuleItem } from './explain-file.js';
import { documentOf, shownWith } from './safe.js';

const LIMIT = 50;

function fileLines(files: string[]): string[] {
  const lines = files.slice(0, LIMIT).map((file) => `    ${file}`);
  return files.length > LIMIT ? [...lines, `    ... ${files.length - LIMIT} more (--json lists all)`] : lines;
}

export interface FolderAnswer {
  path: string;
  files: number;
  // The types of the files below, in the order of the law; null counts the files with no type.
  types: { type: string | null; files: number }[];
}

export function folderJson({ path, files, types }: FolderAnswer): string {
  return documentOf({ schema: 'lawcheck-explain/0', subject: 'directory', path, files, types });
}

export function folderText({ path, files, types }: FolderAnswer, hide: Hide): string {
  const shown = shownWith(hide);
  const lines = [`${shown(path)}  ${plural(files, 'file')}`, ...types.map((t) => `  ${t.type ?? 'no type'}  ${plural(t.files, 'file')}`)];
  return lines.join('\n') + '\n';
}

export interface TypeAnswer {
  type: TypeDef;
  chain: TypeDef[];
  rules: RuleItem[];
  files: string[];
}

export function typeJson({ type, chain, rules, files }: TypeAnswer): string {
  return documentOf({
    schema: 'lawcheck-explain/0',
    subject: 'type',
    id: type.id,
    chain: chain.map((t) => t.id),
    about: type.about,
    paths: type.paths,
    content: type.expression,
    may_use: mayUseJson(type),
    language: languageOf(type)?.language ?? null,
    rules: rules.map(({ review: _review, ...rest }) => rest),
    subtypes: type.types.map((t) => t.id),
    waivers: takesWaivers(type),
    files,
  });
}

export function typeText({ type, chain, rules, files }: TypeAnswer, hide: Hide): string {
  const shown = shownWith(hide);
  const lines = [`type ${typeTitle(type, chain, shown)}`, `  paths:  ${shown(type.paths.join(', '))}`];
  if (type.expression !== null) lines.push(`  content:  ${shown(type.expression)}`);
  lines.push(mayUseLine(type));
  const declared = languageOf(type);
  if (declared !== null) lines.push(`  language:  ${declared.language}${declared.from === type ? '' : `, from ${declared.from.id}`}`);
  lines.push(...ruleLines(rules));
  if (!takesWaivers(type)) lines.push('  waivers:  not read; a waiver marker in its files is text');
  lines.push(`  subtypes:  ${type.types.length === 0 ? 'none' : type.types.map((t) => t.id).join(', ')}`);
  lines.push(`  files:  ${files.length}`, ...fileLines(files));
  return lines.join('\n') + '\n';
}

export interface RuleAnswer {
  rule: Rule;
  kind: 'script' | 'reviewer';
  onTypes: string[];
  files: string[];
  // How many of the files have a verdict for their content, or null for a script rule.
  reviewed: number | null;
  reviewer: { name?: string; provider: string; model: string | null; from: Sources } | null;
  // The reviewer with its settings in words, or null when none is set.
  judge: string | null;
}

function ruleFile({ rule, kind }: RuleAnswer): string {
  return `${RULES_DIR}${rule.id}.${kind === 'script' ? 'mjs' : 'md'}`;
}

export function ruleJson(answer: RuleAnswer): string {
  const { rule, kind, onTypes, files, reviewed, reviewer } = answer;
  return documentOf({
    schema: 'lawcheck-explain/0',
    subject: 'rule',
    id: rule.id,
    kind,
    status: rule.status,
    scope: rule.scope,
    why: rule.why,
    file: ruleFile(answer),
    context: rule.context === null ? null : rule.context.map((item) => item.path),
    companion: rule.companion?.path ?? null,
    types: onTypes,
    files,
    reviewed,
    reviewer,
  });
}

export function ruleText(answer: RuleAnswer): string {
  const { rule, kind, onTypes, files, reviewed, judge } = answer;
  const lines = [`rule ${rule.id}  ${kind}  ${rule.status}`, `  why:  ${rule.why}`, `  file:  ${ruleFile(answer)}`];
  if (rule.context !== null) lines.push(`  context:  ${rule.context.map((item) => item.path).join(', ')}`);
  if (rule.companion !== null) lines.push(`  companion:  ${rule.companion.path}`);
  if (kind === 'reviewer') lines.push(`  judged by:  ${judge ?? 'no reviewer set'}`);
  if (rule.scope === 'project') return [...lines, '  scope:  the whole project, in one call for each check; no type lists it'].join('\n') + '\n';
  if (onTypes.length === 0) {
    lines.push('  on types:  none; it judges no file until a type lists it', '  binds:  0 files');
    return lines.join('\n') + '\n';
  }
  const verdictPart = reviewed === null ? '' : `; ${reviewed} ${reviewed === 1 ? 'has' : 'have'} a verdict for their content`;
  lines.push(`  on types:  ${onTypes.join(', ')}`, `  binds:  ${plural(files.length, 'file')}${verdictPart}`, ...fileLines(files));
  return lines.join('\n') + '\n';
}
