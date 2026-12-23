import type { TypeDef } from '../core/law/law.js';
import { listInForce, mayUsePart } from '../core/law/may-use.js';
import { documentOf, shownWith } from './safe.js';
import type { Shown } from './safe.js';
import type { Hide } from '../core/review/masking.js';

const REVIEW_TEXT = {
  reviewed: 'reviewed',
  failed: 'failed earlier',
  'too-large': 'too large to review',
  'not-reviewed': 'not reviewed',
};

export type Review = keyof typeof REVIEW_TEXT;

const NO_LIST = 'any file; no type on the way up has may_use';

export interface RuleItem {
  id: string;
  kind: 'script' | 'reviewer';
  status: string;
  why: string;
  from: string;
  review: Review | null;
}

export interface Matched {
  type: string;
  pattern: string;
  content: string | null;
}

export interface FileAnswer {
  path: string;
  exists: boolean;
  type: TypeDef | null;
  chain: TypeDef[];
  none: string | null;
  matched: Matched[];
  notMatched: { type: string; content: string }[];
  then: string | null;
  uses: { read: boolean; language: string | null; from: string | null } | null;
  rules: RuleItem[];
  waivers: { line: number; rule: string; reason: string }[];
}

export function mayUseLine(type: TypeDef): string {
  return `  may use:  ${mayUsePart(type, '  ') ?? NO_LIST}`;
}

export function mayUseJson(type: TypeDef | null): { types: string[]; from: string | null } | null {
  if (type === null) return null;
  const inForce = listInForce(type);
  if (inForce === null) return null;
  return { types: inForce.list, from: inForce.from === type ? null : inForce.from.id };
}

export function ruleLines(rules: RuleItem[]): string[] {
  if (rules.length === 0) return ['  rules:  none'];
  return ['  rules:', ...rules.map((r) => `    ${r.id}  ${r.kind}  ${r.status}  from ${r.from}${r.review === null ? '' : `  ${REVIEW_TEXT[r.review]}`}  ${r.why}`)];
}

export function typeTitle(type: TypeDef, chain: TypeDef[], shown: Shown): string {
  return `${type.id}  (${chain.map((t) => t.id).join(' > ')})${type.about === null ? '' : `  ${shown(type.about)}`}`;
}

function matchedLine({ matched, notMatched }: FileAnswer, shown: Shown): string {
  const taken = matched.map((m) => `${m.type} by "${shown(m.pattern)}"${m.content === null ? '' : ` and content "${shown(m.content)}"`}`);
  const not = notMatched.map((n) => `not ${n.type}: content "${shown(n.content)}" does not match`);
  return `  matched:  ${[...taken, ...not].join(', ')}`;
}

function usesText({ read, language, from }: NonNullable<FileAnswer['uses']>): string {
  if (!read) return 'not read: Lawcheck has no reader for this file';
  if (language === null) return 'none: the file has no script block';
  return from === null ? `read as ${language}` : `read as ${language}, the language of the type ${from}`;
}

function waiverLines({ path, waivers }: FileAnswer, shown: Shown): string[] {
  if (waivers.length === 0) return ['  waivers:  none'];
  return ['  waivers:', ...waivers.map((w) => `    ${shown(path)}:${w.line}  ${w.rule}  ${shown(w.reason)}`)];
}

export function fileText(answer: FileAnswer, hide: Hide): string {
  const shown = shownWith(hide);
  const { path, exists, type, chain, none, then, uses, rules } = answer;
  const lines = [exists ? shown(path) : `${shown(path)}  (does not exist yet)`];
  if (type === null) {
    lines.push(none !== null ? `  type:  none: ${none}` : `  type:  depends on its text: ${then}`);
    return lines.join('\n') + '\n';
  }
  lines.push(`  type:  ${typeTitle(type, chain, shown)}`, matchedLine(answer, shown));
  if (then !== null) lines.push(`  then:  ${then}`);
  lines.push(mayUseLine(type));
  if (uses !== null) lines.push(`  uses:  ${usesText(uses)}`);
  lines.push(...ruleLines(rules));
  if (exists) lines.push(...waiverLines(answer, shown));
  else if (/[*?[\]{}]/.test(path)) lines.push('  pattern:  none; explain takes one path, so * ? [ ] { } in it are letters of a name and select nothing');
  return lines.join('\n') + '\n';
}

export function fileJson(answer: FileAnswer): string {
  return documentOf({
    schema: 'lawcheck-explain/0',
    subject: 'file',
    path: answer.path,
    exists: answer.exists,
    type: answer.type?.id ?? null,
    chain: answer.chain.map((t) => t.id),
    about: answer.type?.about ?? null,
    none: answer.none,
    matched: answer.matched,
    not_matched: answer.notMatched,
    then: answer.then,
    may_use: mayUseJson(answer.type),
    uses: answer.uses === null ? null : { read: answer.uses.read, language: answer.uses.language },
    rules: answer.rules,
    waivers: answer.waivers,
  });
}
